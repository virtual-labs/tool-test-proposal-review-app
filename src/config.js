export function config(env = process.env) {
  const required = ['APP_ORIGIN','DATABASE_URL','DATABASE_CA_CERT','REDIS_REST_URL','REDIS_REST_TOKEN','OTP_SECRET','MAIL_RELAY_URL','MAIL_RELAY_SECRET'];
  for (const key of required) if (!env[key]) throw new Error(`Missing server configuration: ${key}`);
  const origin = new URL(env.APP_ORIGIN);
  if (origin.origin !== env.APP_ORIGIN || (!['localhost','127.0.0.1'].includes(origin.hostname) && origin.protocol !== 'https:')) throw new Error('APP_ORIGIN must be an exact HTTPS origin (HTTP allowed on localhost).');
  if(env.OTP_SECRET.length<32)throw new Error('OTP_SECRET must contain at least 32 random characters.');
  if(env.MAIL_RELAY_SECRET.length<32 || env.MAIL_RELAY_SECRET===env.OTP_SECRET)throw new Error('MAIL_RELAY_SECRET must be at least 32 random characters and differ from OTP_SECRET.');
  const relay=new URL(env.MAIL_RELAY_URL);
  if(relay.protocol!=='https:'||relay.hostname!=='script.google.com'||relay.port||relay.username||relay.password||relay.search||relay.hash||!/^\/macros\/s\/[\w-]+\/exec$/.test(relay.pathname))throw new Error('MAIL_RELAY_URL must be the Google Apps Script HTTPS /exec deployment URL.');
  if (new URL(env.REDIS_REST_URL).protocol !== 'https:') throw new Error('Redis REST endpoint must use HTTPS');
  // The portal connects as portal_app (transaction pooler), so the database's access rules apply.
  if (!/^postgres(ql)?:\/\/portal_app[.:@]/.test(env.DATABASE_URL)) throw new Error('DATABASE_URL must sign in as portal_app.');
  return {origin:origin.origin, secure:origin.protocol === 'https:',
    databaseUrl:env.DATABASE_URL, databaseCa:env.DATABASE_CA_CERT,
    otpSecret:env.OTP_SECRET, redisUrl:env.REDIS_REST_URL.replace(/\/$/,''), redisToken:env.REDIS_REST_TOKEN,
    sessionSeconds:7200, mailRelayUrl:env.MAIL_RELAY_URL, mailRelaySecret:env.MAIL_RELAY_SECRET,
    // PORTAL_READ_ONLY=true pauses every save (for maintenance); signing in and viewing still work.
    readOnly:String(env.PORTAL_READ_ONLY||'').trim().toLowerCase()==='true'};
}
