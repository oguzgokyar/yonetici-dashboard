import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function setup(response) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE project_social_accounts(project_id TEXT, integration_id TEXT, identifier TEXT, service TEXT, disabled INTEGER);
    INSERT INTO project_social_accounts VALUES ('pilot','ig','instagram','openpost',0),('other','ig2','instagram','openpost',0);
    CREATE TABLE content_posts(project_id TEXT, integration_id TEXT, postiz_post_id TEXT, status TEXT);
    INSERT INTO content_posts VALUES ('pilot','ig','p1','published'),('other','ig2','p2','published');`);
  const calls = [];
  const source = readFileSync(new URL('../src/lib/server/openpost-client.ts', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const send = async (url, init) => { calls.push([new URL(url), init.method ?? 'GET']); return Response.json(typeof response==='function'?response(new URL(url)):response); };
  db.exec(`CREATE TABLE integration_configs(service TEXT, enabled INTEGER, base_url TEXT, encrypted_api_key TEXT, settings_json TEXT);
    INSERT INTO integration_configs VALUES ('openpost',1,'https://provider.invalid','fixture','{"default_workspace_id":"ws"}');`);
  new Function('exports','require','fetch',code)(exports, name => ({
    '@/lib/server/database': { getDatabase: () => db },
    '@/lib/server/secrets': { decryptSecret: () => 'fixture', maskSecret: () => 'masked' },
  }[name] ?? {}), send);
  return { api:exports, calls, db, read: (id='ig', days=30) => exports.fetchProjectAnalytics('pilot', id, days) };
}
test('OpenPost previews filter workspace, account, hidden and mismatched comments',async t=>{
 const message={workspace_id:'ws',platform:'instagram',social_account_id:'ig',last_message_at:'2026-12-01',last_message_preview:'hello',id:'1'};
 const comment={id:'2',rendition_id:'rend',created_at:'2026-12-01',text:'nice'};
 const {api,db,calls}=setup({items:[message,{...message,social_account_id:'foreign'},{...message,workspace_id:'wrong'}],comments:[comment,{...comment,hidden:true},{...comment,rendition_id:'other'}]});
 t.after(()=>db.close());assert.equal((await api.readConversations('ig','instagram')).length,1);assert.equal((await api.readComments('rend')).length,1);
 assert.deepEqual(calls.map(c=>c[1]),['GET','GET']);
});
test('cursor repeats stop and duplicates count once',async t=>{
 const {db,calls,read}=setup(url=>({accounts:[account],content:url.searchParams.has('cursor')?[item,item]:[],content_next_cursor:'next'}));
 t.after(()=>db.close());const data=await read();assert.equal(data.measured.length,1);assert.equal(calls.length,2);assert.equal(data.incomplete,true);
});

const account = {id:'ig', platform:'instagram', status:'ok', metrics:{followers:16}, last_synced_at:'2026-12-22T00:00:00Z'};
for(const platform of ['instagram','youtube','facebook']) test(`OpenPost scoped metrics: ${platform}`,async t=>{
  const watch={availability:'available',value:3600000,metadata:{unit:'milliseconds',aggregation:'reporting_period_total',period_start:'2026-12-01',period_end:'2026-12-22'}};
  const {db,read}=setup({accounts:[{...account,platform}],content:[{...item,platform,metrics:{saves:0,shares:3,likes:4,reactions:5},rendition_id:'rend',measurements:{estimated_watch_time:watch}}]});
  t.after(()=>db.close());db.prepare('UPDATE project_social_accounts SET identifier=? WHERE integration_id=?').run(platform,'ig');
  const {measured:[row],recent}=await read();
  assert.equal(row.shares,3);assert.equal(row.saves,platform==='instagram'?0:null);
  assert.equal(row.likes,platform==='facebook'?5:4);assert.equal(row.renditionId,'rend');
  assert.equal(row.watch?.ms,platform==='youtube'?3600000:undefined);
  assert.equal('renditionId' in recent[0],false);
});

test('Asistan: inactive, unrelated and unconfigured channels do not trigger outbound reads', async t => {
  const {db,calls,read} = setup({accounts:[account]});
  t.after(() => db.close());
  db.exec(`INSERT INTO project_social_accounts VALUES ('pilot','fb','facebook','openpost',0),('pilot','yt','youtube','openpost',1)`);
  db.exec("INSERT INTO project_social_accounts VALUES ('pilot','pin','pinterest','openpost',0)");
  for (const id of ['ig2','pin','yt']) await assert.rejects(read(id),/Geçersiz/);
  await assert.rejects(read('ig',90),/Geçersiz/);
  assert.equal(calls.length,0);
});

test('Asistan: no measurement is not a zero or an authentication failure', async t => {
  const {db,read} = setup({accounts:[{...account,status:'permission_required',error_code:'feature_disabled',last_synced_at:'0001-01-01T00:00:00Z'}]});
  t.after(() => db.close());
  const result = await read();
  assert.equal(result.followers,null);
  assert.equal(result.syncedAt,null);
  assert.equal(result.state,'feature_disabled');
  assert.equal(result.netChange,null);
});

test('Asistan: never use workspace trend or another channel to infer account growth', async t => {
  const {db,read} = setup({accounts:[{...account,follower_delta:-2,follower_series:[{date:'2026-12-21',value:18},{date:'2026-12-22',value:16}]}],follower_series:[{date:'2026-12-21',value:500}]});
  t.after(() => db.close());
  const result = await read('ig',7);
  assert.equal(result.netChange,-2);
  assert.equal(result.syncedAt,account.last_synced_at);
  assert.deepEqual(result.series.map(s=>s.value),[18,16]);
});
const item = {publication_id:'p1', platform:'instagram', account_id:'ig', published_at:'2026-12-21T11:00:00Z', status:'ok', metrics:{likes:0}};

test('Asistan: an account linked only to this brand counts posts published outside Marka Motoru', async t => {
  const {db,read} = setup({accounts:[account],content:[item,{...item,publication_id:'external',metrics:{views:27306}},{...item,publication_id:'p2'}]});
  t.after(() => db.close());
  assert.deepEqual((await read()).measured.map(m=>m.publicationId).sort(),['external','p1']);
  db.exec("INSERT INTO project_social_accounts VALUES ('other','ig','instagram','openpost',0)");
  assert.deepEqual((await read()).measured.map(m=>m.publicationId),['p1']);
});

test('Asistan: shared workspace rows and unrelated publication details never leave the server', async t => {
  const {db,calls,read} = setup({accounts:[{...account,id:'ig2',username:'private'},account],summary:{secret:'private'},
    content:[{...item,publication_id:'p2',account_id:'ig2'}, {...item,publication_id:'p2'}, {...item,title:'private'}]});
  t.after(() => db.close());
  const result = await read();
  assert.equal(result.followers,16);
  assert.deepEqual(result.recent.map(x=>x.publicationId),['p1']);
  assert.equal(result.recent[0].likes,0);
  assert.equal(result.recent[0].views,null);
  assert.doesNotMatch(JSON.stringify(result),/private|ig2|p2/);
  assert.equal(calls.length,1);
  const [[url,method]]=calls;
  assert.equal(method,'GET');
  assert.equal(url.pathname,'/api/v1/analytics');
  assert.equal(url.searchParams.get('workspace_id'),'ws');
  assert.equal(url.searchParams.get('account_id'),'ig');
  assert.equal(url.searchParams.get('days'),'30');
});
