import { randomUUID } from 'node:crypto';
import { AppError, digest, opaque, protect } from './security.js';

export const reservation = 50000;
export const solModel = 'gpt-6.2-sol';
export const models = [solModel, 'gpt-4.1-mini', 'gpt-4.1-nano'];
// Reserve against the maximum request envelope at Sol's higher token rates.
export const modelReservation = model => model===solModel ? 350000 : reservation;

export function makeStore(query, encryptionKey) {
  const box = protect(encryptionKey);
  const one = async (sql, params = []) => (await query(sql, params))[0];
  const owner = s => [s.account, s.staff, s.job];
  const binding = s => owner(s).join('/');
  const conversation = (row, s) => row && ({
    id: row.id, title: box.open(row.title, binding(s) + '/' + row.id + '/title'),
    messages: JSON.parse(box.open(row.messages, binding(s) + '/' + row.id)),
    revision: row.revision, changed: row.changed,
  });

  return {
    async ticket(session) {
      const token = opaque();
      await query("INSERT INTO sessions VALUES ($1,$2,$3,$4,$5,now()+interval '90 seconds',true)",
        [digest(token), ...owner(session), box.seal(session.oauth, binding(session))]);
      return token;
    },
    async exchange(ticket,account) {
      const token = opaque();
      const row = await one(`UPDATE sessions SET token=$2,ticket=false,expires=now()+interval '12 minutes'
        WHERE token=$1 AND account=$3 AND ticket AND expires>now() RETURNING staff`, [digest(ticket),digest(token),account]);
      return row && {token,staff:row.staff};
    },
    async session(token) {
      const row = await one('SELECT * FROM sessions WHERE token=$1 AND NOT ticket AND expires>now()', [digest(token)]);
      if (row) row.oauth = box.open(row.oauth, binding(row));
      return row;
    },
    async settings(account) {
      const row = await one('SELECT * FROM settings WHERE account=$1',[account]);
      return row ?? { model:models[0], budget:0, readonly:true, disabled:false, retention:30 };
    },
    async saveSettings(account, value) {
      const {model,budget,readonly,disabled,retention} = value;
      await query(`INSERT INTO settings VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT(account)
        DO UPDATE SET model=$2,budget=$3,readonly=$4,disabled=$5,retention=$6`,
        [account,model,budget,readonly,disabled,retention]);
    },
    audit: (s,event,ref=null) => query('INSERT INTO audit(account,staff,job,event,ref) VALUES ($1,$2,$3,$4,$5)', [...owner(s),event,ref]),
    auditList: s => query('SELECT staff,job,event,ref,at FROM audit WHERE account=$1 ORDER BY id DESC LIMIT 100',[s.account]),
    async usage(account) {
      return await one(`SELECT micros,requests,input_tokens,output_tokens FROM usage
        WHERE account=$1 AND period=date_trunc('month',now() AT TIME ZONE 'UTC')::date`,[account])
        ?? {micros:0,requests:0,input_tokens:0,output_tokens:0};
    },
    async reserve(s,reservedMicros=reservation) {
      const rate = await one(`INSERT INTO rate_limits VALUES ($1,$2,floor(extract(epoch from now())/60),1)
        ON CONFLICT(account,staff,minute_bucket) DO UPDATE SET requests=rate_limits.requests+1
        WHERE rate_limits.requests<8 RETURNING requests`, [s.account,s.staff]);
      if (!rate) throw new AppError(429,'Too many requests. Try again in a minute.');
      const reserved = await one(`INSERT INTO usage(account,period,micros,requests)
        SELECT $1,date_trunc('month',now() AT TIME ZONE 'UTC')::date,$2,1 FROM settings
        WHERE account=$1 AND NOT disabled AND (budget IS NULL OR budget >= $2::bigint)
        ON CONFLICT(account,period) DO UPDATE SET micros=usage.micros+$2,requests=usage.requests+1
        WHERE EXISTS (SELECT 1 FROM settings WHERE account=$1 AND NOT disabled
          AND (budget IS NULL OR usage.micros+$2 <= budget))
        RETURNING period`,[s.account,reservedMicros]);
      if (!reserved) throw new AppError(429,'The monthly AI spending limit is reached or AI is disabled.');
      return reserved.period;
    },
    settle: (account, period, actual, input, output, reservedMicros=reservation) => query(`UPDATE usage SET micros=micros-$3+$4,
      input_tokens=input_tokens+$5,output_tokens=output_tokens+$6 WHERE account=$1 AND period=$2`,
      [account,period,reservedMicros,actual,input,output]),
    async list(s,retention) {
      const rows = await query(`SELECT id,title,changed FROM conversations WHERE account=$1 AND staff=$2 AND job=$3
        AND changed>now()-make_interval(days=>$4) ORDER BY changed DESC LIMIT 50`, [...owner(s),retention]);
      return rows.map(row => ({...row,title:box.open(row.title,binding(s)+'/'+row.id+'/title')}));
    },
    async read(s,id,retention) {
      const row = await one(`SELECT * FROM conversations WHERE account=$1 AND staff=$2 AND job=$3 AND id=$4
        AND changed>now()-make_interval(days=>$5)`, [...owner(s),id,retention]);
      if (!row) throw new AppError(404,'Conversation unavailable.');
      return conversation(row,s);
    },
    async save(s,current,title,messages) {
      const id = current?.id ?? randomUUID();
      const key = binding(s)+'/'+id;
      const contents = box.seal(JSON.stringify(messages),key);
      const row = current
        ? await one(`UPDATE conversations SET messages=$5,changed=now(),revision=revision+1
          WHERE account=$1 AND staff=$2 AND job=$3 AND id=$4 AND revision=$6 RETURNING *`,
          [...owner(s),id,contents,current.revision])
        : await one(`INSERT INTO conversations (account,staff,job,id,messages,title)
          VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [...owner(s),id,contents,box.seal(title,key+'/title')]);
      if (!row) throw new AppError(409,'This conversation changed in another window. Reopen it and try again.');
      return conversation(row,s);
    },
    async remove(s,id) {
      return !!await one('DELETE FROM conversations WHERE account=$1 AND staff=$2 AND job=$3 AND id=$4 RETURNING id',[...owner(s),id]);
    },
    async startQuote(s,target) {
      const id=randomUUID();
      const row=await one(`INSERT INTO actions(id,account,staff,job,state,expires,fingerprint,receipt)
        VALUES ($1,$2,$3,$4,'quote_writing',now()+interval '3 minutes','native-quote-job',$5)
        ON CONFLICT(account,job,fingerprint) DO UPDATE SET id=EXCLUDED.id,staff=EXCLUDED.staff,
          expires=EXCLUDED.expires,state='quote_writing',receipt=EXCLUDED.receipt
        WHERE actions.state='quote_retry' OR (actions.state='quote_saved' AND actions.receipt<>EXCLUDED.receipt)
          OR (actions.state='quote_writing' AND actions.expires<now()) RETURNING id`,[id,...owner(s),target]);
      if (row) return {id};
      const prior=await one("SELECT state,receipt FROM actions WHERE account=$1 AND job=$2 AND fingerprint='native-quote-job'",[s.account,s.job]);
      if (prior?.state==='quote_saved' && prior.receipt===target) return {already:true};
      throw new AppError(409,'A quote is being prepared or needs a check in the job diary.');
    },
    async quoteStage(id,from,to,receipt=null) {
      const row=await one('UPDATE actions SET state=$3,receipt=coalesce($4,receipt) WHERE id=$1 AND state=$2 RETURNING id',[id,from,to,receipt]);
      if (!row) throw new AppError(409,'The quote changed. Open the job diary to check it.');
    },
    async propose(s, fingerprint) {
      const row = await one(`INSERT INTO actions(id,account,staff,job,state,expires,fingerprint)
        VALUES ($1,$2,$3,$4,'proposed',now()+interval '5 minutes',$5)
        ON CONFLICT(account,job,fingerprint) DO UPDATE SET id=EXCLUDED.id,staff=EXCLUDED.staff,expires=EXCLUDED.expires
        WHERE actions.state='proposed' AND (actions.staff=EXCLUDED.staff OR actions.expires<=now()) RETURNING id`,
        [randomUUID(),...owner(s),fingerprint]);
      if (!row) throw new AppError(409,'This text already has a diary request. Check the job diary and audit log.');
      return row.id;
    },
    async claim(s,id,fingerprint) {
      return !!await one(`UPDATE actions SET state='pending' WHERE account=$1 AND staff=$2 AND job=$3 AND id=$4
        AND fingerprint=$5 AND state='proposed' AND expires>now() RETURNING id`,[...owner(s),id,fingerprint]);
    },
    finish: (id,state,receipt) => query('UPDATE actions SET state=$2,receipt=$3 WHERE id=$1 AND state=\'pending\'',[id,state,receipt]),
    async purge() {
      await query('DELETE FROM sessions WHERE expires<=now()',[]);
      await query('DELETE FROM rate_limits WHERE minute_bucket<floor(extract(epoch from now())/60)-60',[]);
      await query(`DELETE FROM conversations c WHERE changed<=now()-make_interval(days=>
        coalesce((SELECT retention FROM settings s WHERE s.account=c.account),30))`,[]);
      await query("DELETE FROM actions WHERE state='proposed' AND expires<now()",[]);
      await query("DELETE FROM audit WHERE at<now()-interval '180 days'",[]);
    },
  };
}
