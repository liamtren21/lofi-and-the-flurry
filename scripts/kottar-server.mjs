import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanName, heroPoints } from '../src/leaderboard/score-rules.ts';

const root=realpathSync(fileURLToPath(new URL('../',import.meta.url)));
const dir=process.env.KOTTAR_DATA || join(process.env.LOCALAPPDATA || homedir(),'Lofi-Before-the-Thaw','records');
mkdirSync(dir,{recursive:true});
const db=new DatabaseSync(join(dir,'boards.sqlite'));
db.exec(`
 PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS players(player TEXT PRIMARY KEY, name TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS best(board TEXT, player TEXT, score INTEGER, night INTEGER, lanterns INTEGER,
   PRIMARY KEY(board,player));
 CREATE INDEX IF NOT EXISTS ranking ON best(board, score);
 CREATE TABLE IF NOT EXISTS receipts(player TEXT, submission TEXT, result TEXT, PRIMARY KEY(player,submission));
`);
const boards=['heroes','fastest','family','memories'];
const idPattern=/^[a-f0-9]{32}$/;
function requireValid(ok) {
 if(!ok) throw Object.assign(new Error('Invalid record.'),{status:400});
}
function view(board,player,limit) {
 const order=board==='fastest'?'ASC':'DESC';
 const ranked=`WITH ranked AS (SELECT b.rowid AS seq, b.player, p.name, b.score, b.night, b.lanterns,
   rank() OVER(ORDER BY b.score ${order}) AS rank
   FROM best b JOIN players p ON b.player=p.player WHERE b.board=?)`;
 const rows=db.prepare(ranked+' SELECT *,CAST(seq AS TEXT) AS id FROM ranked ORDER BY rank,seq LIMIT ?').all(board,limit);
 const mine=player ? db.prepare(ranked+' SELECT *,CAST(seq AS TEXT) AS id FROM ranked WHERE player=?').get(board,player) : null;
 return {rows,mine:mine??null,total:db.prepare('SELECT COUNT(*) AS n FROM best WHERE board=?').get(board).n};
}
function read(input) {
 const slugs=input.p_boards??boards, player=input.p_player??null, limit=input.p_limit??10;
 requireValid(Array.isArray(slugs)&&slugs.length<=4&&slugs.every(s=>boards.includes(s)));
 requireValid(Number.isInteger(limit)&&limit>=1&&limit<=50&&(!player||idPattern.test(player)));
 return {boards:Object.fromEntries(slugs.map(s=>[s,view(s,player,limit)]))};
}
function save(input) {
 const {playerKey,playerName,submissionId,night,crew,seconds,gifts,lanterns,keepsakes,rescued,victory}=input;
 const name=cleanName(playerName);
 requireValid(!name.error&&typeof playerKey==='string'&&idPattern.test(playerKey));
 const player=createHash('sha256').update(playerKey).digest('hex').slice(0,32);
 const result={player,boards:{}};
 if(input.action==='rename'){
  db.prepare('UPDATE players SET name=? WHERE player=?').run(name.value,player);
  return result;
 }
 requireValid(typeof submissionId==='string'&&/^[0-9a-f-]{36}$/.test(submissionId));
 const old=db.prepare('SELECT result FROM receipts WHERE player=? AND submission=?').get(player,submissionId);
 if(old)return JSON.parse(old.result);
 const bounded=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
 requireValid(bounded(night,1,100000)&&bounded(crew,1,5000)&&bounded(gifts,0,10000)&&bounded(lanterns,0,11)
   &&bounded(keepsakes,0,25)&&bounded(rescued,0,100000)&&bounded(seconds,0,1000000)
   &&typeof victory==='boolean'&&(!victory||(night===5&&seconds>0)));
 const entries={};
 if(victory){
  entries.heroes=heroPoints(gifts,lanterns,crew);
  entries.fastest=seconds;
 }
 if(rescued && night<=5) entries.family=rescued;
 if(keepsakes)entries.memories=keepsakes;
 db.exec('BEGIN IMMEDIATE');
 try {
  db.prepare('INSERT INTO players VALUES (?,?) ON CONFLICT(player) DO UPDATE SET name=excluded.name').run(player,name.value);
  for(const [board,score] of Object.entries(entries)){
   const previous=db.prepare('SELECT score FROM best WHERE board=? AND player=?').get(board,player);
   const improved=!previous||(board==='fastest'?score<previous.score:score>previous.score);
   if(improved)db.prepare('INSERT OR REPLACE INTO best VALUES (?,?,?,?,?)').run(board,player,score,night,lanterns);
   result.boards[board]={rank:view(board,player,0).mine.rank,improved};
  }
  db.prepare('INSERT INTO receipts VALUES (?,?,?)').run(player,submissionId,JSON.stringify(result));
  db.exec('COMMIT');
  return result;
 }catch(e){db.exec('ROLLBACK');throw e;}
}
const types={'.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.html':'text/html','.wasm':'application/wasm','.svg':'image/svg+xml','.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.ttf':'font/ttf','.ogg':'audio/ogg','.wav':'audio/wav','.mp3':'audio/mpeg','.m4a':'audio/mp4','.webm':'video/webm','.mp4':'video/mp4','.glb':'model/gltf-binary'};
const server=createServer(async(req,res)=>{
 const json=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data))};
 try{
  const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  if(path.startsWith('/api/')){
   if(req.headers.origin&&req.headers.origin!=='http://'+req.headers.host)return json(403,{error:'Origin mismatch.'});
   if(req.method!=='POST'||!req.headers['content-type']?.startsWith('application/json'))return json(405,{error:'Expected JSON POST.'});
   let data='';
   req.setEncoding('utf8');
   for await(const chunk of req){data+=chunk;requireValid(data.length<=4096);}
   const body=JSON.parse(data);
   requireValid(body && typeof body==='object');
   if(path==='/api/kottar/boards')return json(200,read(body));
   if(path==='/api/kottar/scores')return json(200,save(body));
   return json(404,{error:'Unknown endpoint.'});
  }
  if(!['GET','HEAD'].includes(req.method))return json(405,{});
  const file=realpathSync(resolve(root,'.'+(path==='/'?'/index.html':path)));
  if(!file.startsWith(root+sep)||!statSync(file).isFile()||/(^|[\\/])\.(env|git)(\.|[\\/]|$)/i.test(file))return json(404,{});
  const size=statSync(file).size;
  const headers={'Content-Type':types[extname(file).toLowerCase()]||'application/octet-stream','Cache-Control':'no-cache','Accept-Ranges':'bytes'};
  const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'');
  const start=range?Number(range[1]):0,end=range?.[2]?Math.min(size-1,Number(range[2])):size-1;
  if(range&&start>end){res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end();}
  if(range)headers['Content-Range']=`bytes ${start}-${end}/${size}`;
  res.writeHead(range?206:200,{...headers,'Content-Length':end-start+1});
  if(req.method==='HEAD'||!size)return res.end();
  const stream=createReadStream(file,{start,end});
  res.on('close',()=>stream.destroy());
  stream.on('error',()=>res.destroy()).pipe(res);
 }catch(e){
  if(e.code==='ENOENT'||e.code==='ENOTDIR')return json(404,{});
  if(e instanceof SyntaxError||e.status===400)return json(400,{error:'Invalid record.'});
  console.error(e.message);json(500,{error:'Records unavailable.'});
 }
});
server.listen(Number(process.env.LOFI_PORT??8338),'127.0.0.1',()=>console.log('Lofi listening on',server.address().port));
