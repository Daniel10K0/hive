const ORIGINS=new Set(['https://daniel10k0.github.io','https://pchelobazar.pages.dev']);
const SIZE=128, PALETTE='0123456789abcdefghijklmno', WAIT=3000;

const ADMIN_HASH='5aff196e0e77b4d58f6d470eaec5876e6bcdd5c0b356274b3f13c46ce8bd3f0f';
async function adminAuthorized(req){
 const token=req.headers.get('Authorization')||'';
 if(!/^Bearer [A-Za-z0-9_-]{43}$/.test(token))return false;
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token.slice(7))));
 const got=[...bytes].map(x=>x.toString(16).padStart(2,'0')).join('');
 let diff=0;for(let i=0;i<64;i++)diff|=got.charCodeAt(i)^ADMIN_HASH.charCodeAt(i);return diff===0;
}
async function adminRoute(u,req,env,json){
 if(req.method!=='POST'||!await adminAuthorized(req))return json({error:'unauthorized'},403);
 if(u.pathname==='/admin/check')return json({admin:true});
 if(u.pathname!=='/admin/paint')return json({error:'not_found'},404);
 if(!req.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'invalid'},415);
 if(Number(req.headers.get('Content-Length')||0)>16000)return json({error:'invalid'},413);
 let p;try{const t=await req.text();if(t.length>16000)return json({error:'invalid'},413);p=JSON.parse(t)}catch{return json({error:'invalid'},400)}
 if(!p||typeof p.color!=='string'||p.color.length!==1||!PALETTE.includes(p.color)||!Array.isArray(p.cells)||!p.cells.length||p.cells.length>1024||p.cells.some(i=>!Number.isInteger(i)||i<0||i>=SIZE*SIZE))return json({error:'invalid'},400);
 const cells=[...new Set(p.cells)];
 // Commit against the current revision, retry if another player's write won.
 for(let attempt=0;attempt<6;attempt++){
  const board=await env.DB.prepare('SELECT pixels,rev FROM board WHERE id=1').first();
  if(!board||board.pixels.length!==SIZE*SIZE)return json({error:'unavailable'},503);
  const next=board.pixels.split('');let changed=0;
  for(const i of cells){if(next[i]!==p.color){next[i]=p.color;changed++}}
  if(!changed)return json({ok:true,size:SIZE,rev:board.rev,pixels:board.pixels,cooldown:WAIT,changed:0});
  const data=next.join('');
  const result=await env.DB.prepare('UPDATE board SET pixels=?,rev=rev+? WHERE id=1 AND rev=?').bind(data,changed,board.rev).run();
  if(result.meta.changes===1)return json({ok:true,size:SIZE,rev:board.rev+changed,pixels:data,cooldown:WAIT,changed});
 }
 return json({error:'busy'},409);
}

async function actorKey(req){
 const ip=req.headers.get('CF-Connecting-IP');
 if(!ip)return null;
 // Short-lived pseudonymous identifier, not a client's supplied ID.
 const material=new TextEncoder().encode('pchelobazar-pixels-v1|'+ip);
 const digest=await crypto.subtle.digest('SHA-256',material);
 return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
export default {async fetch(req,env,ctx){
 const u=new URL(req.url);
 const origin=req.headers.get('Origin'),corsOrigin=ORIGINS.has(origin)?{'Access-Control-Allow-Origin':origin}:{};
 const json=(val,status=200,extra={})=>new Response(JSON.stringify(val),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...corsOrigin,'Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization','Vary':'Origin',...extra}});
 if(origin&&!ORIGINS.has(origin))return json({error:'origin'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{...corsOrigin,'Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Max-Age':'86400','Vary':'Origin'}});
 try{
  if(u.pathname.startsWith('/admin/'))return await adminRoute(u,req,env,json);
  if(req.method==='GET'&&(u.pathname==='/'||u.pathname==='/board')){
   const b=await env.DB.prepare('SELECT pixels,rev FROM board WHERE id=1').first();
   if(!b||b.pixels.length!==SIZE*SIZE)return json({error:'unavailable'},503);
   return json({size:SIZE,rev:b.rev,pixels:b.pixels,cooldown:WAIT});
  }
  if(req.method!=='POST'||u.pathname!=='/place')return json({error:'not_found'},404);
  if(!req.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'invalid'},415);
  if(Number(req.headers.get('Content-Length')||0)>512)return json({error:'invalid'},413);
  let p;try{const t=await req.text();if(t.length>512)return json({error:'invalid'},413);p=JSON.parse(t)}catch{return json({error:'invalid'},400)}
  if(!p||!Number.isInteger(p.x)||!Number.isInteger(p.y)||p.x<0||p.y<0||p.x>=SIZE||p.y>=SIZE||typeof p.color!=='string'||p.color.length!==1||!PALETTE.includes(p.color))return json({error:'invalid'},400);
  const actor=await actorKey(req);if(!actor)return json({error:'unavailable'},503);
  const now=Date.now(),nonce=crypto.randomUUID(),i=p.y*SIZE+p.x;
  // D1 batch is atomic: a failed cooldown update cannot change the board.
  const statements=[
   env.DB.prepare('INSERT INTO cooldown(actor,last_at,nonce) VALUES(?,?,?) ON CONFLICT(actor) DO UPDATE SET last_at=excluded.last_at,nonce=excluded.nonce WHERE excluded.last_at - cooldown.last_at >= ?').bind(actor,now,nonce,WAIT),
   env.DB.prepare('UPDATE board SET pixels=substr(pixels,1,?) || ? || substr(pixels,?),rev=rev+1 WHERE id=1 AND EXISTS(SELECT 1 FROM cooldown WHERE actor=? AND nonce=?)').bind(i,p.color,i+2,actor,nonce),
   env.DB.prepare('SELECT last_at FROM cooldown WHERE actor=?').bind(actor),
   env.DB.prepare('SELECT pixels,rev FROM board WHERE id=1')
  ];
  const [reservation,write,last,b]=await env.DB.batch(statements);
  const board=b.results?.[0],retry=Math.max(0,Number(last.results?.[0]?.last_at||now)+WAIT-Date.now());
  if(!board)return json({error:'unavailable'},503);
  // Drop old rate keys occasionally; no account or raw IP is retained.
  if(Math.random()<0.03)ctx.waitUntil(env.DB.prepare('DELETE FROM cooldown WHERE last_at < ?').bind(now-86400000).run().catch(()=>{}));
  if(!reservation.meta.changes||!write.meta.changes)return json({error:'cooldown',retryAfterMs:retry||1,size:SIZE,rev:board.rev,pixels:board.pixels},429);
  return json({ok:true,retryAfterMs:retry,size:SIZE,rev:board.rev,pixels:board.pixels});
 }catch(e){return json({error:'unavailable'},503)}
}};
