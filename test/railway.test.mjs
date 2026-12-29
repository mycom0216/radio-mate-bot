import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../core.mjs';
import {seal} from '../spoon.mjs';
import {acquireServerLock} from '../server-lock.mjs';
import {makeBundle} from '../tools/prepare-railway.mjs';
import {prepare} from '../railway-start.mjs';

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'radio-transfer-'));
  t.after(()=>rmSync(root,{force:true,recursive:true,maxRetries:4}));
  const source=join(root,'old'),volume=join(root,'volume'),file=join(root,'copy.rmmove');
  mkdirSync(source);mkdirSync(volume);
  const env={
    NODE_ENV:'production',PUBLIC_DEMO:'false',PUBLIC_URL:'https://fixed.example',DATA_DIR:source,
    TOKEN_KEY:'ab'.repeat(32),SPOON_CLIENT_ID:'test-app',SPOON_CLIENT_SECRET:'test-secret',
    RADIOMATE_MODE:'check',RADIOMATE_PROXY_KEY:'cc'.repeat(32)
  };
  const store=new Store(join(source,'studio.sqlite'));
  store.create('studio','test');
  store.db.exec('CREATE TABLE studio_sessions(key TEXT PRIMARY KEY, data TEXT)');
  store.db.prepare('INSERT INTO tokens VALUES(?,?)').run('studio',seal({access_token:'for-test'},env.TOKEN_KEY));
  store.db.prepare('INSERT INTO studio_sessions VALUES(?,?)').run('sess',seal({room:'studio'},env.TOKEN_KEY));
  store.db.close();
  for(const sub of ['backups','voice','captures','preview-voice']){
    mkdirSync(join(source,sub));
    writeFileSync(join(source,sub,'example'),sub);
  }
  writeFileSync(join(source,'profile-bridge.json'),'{}');
  const incoming=join(volume,'incoming');
  async function stage(mode='--offline'){
    const result=await makeBundle(env,file,mode);
    env.RADIOMATE_MANIFEST_SHA256=result.manifestSha256;
    assert.equal(result.files,6);
    renameSync(file,incoming);
    assert.doesNotMatch(readFileSync(join(incoming,'manifest.json'),'utf8'),/test-secret|for-test/);
  }
  return {stage,volume,env,source,file,incoming};
}

test('offline promotion verifies sessions, keeps files and restarts on the latest DB',async t=>{
  const {stage,env,volume,incoming}=fixture(t);
  await stage();
  assert.equal((await prepare(volume,env)).data,undefined);
  assert(existsSync(incoming));
  env.RADIOMATE_MODE='live';
  const {data}=await prepare(volume,env);
  assert(!existsSync(incoming));
  for(const sub of ['backups','voice','captures','preview-voice'])
    assert.equal(readFileSync(join(data,sub,'example'),'utf8'),sub);
  const db=new DatabaseSync(join(data,'studio.sqlite'));
  assert.equal(db.prepare('SELECT count(*) AS n FROM studio_sessions').get().n,1);
  db.exec('CREATE TABLE subsequent(id INTEGER)');
  db.close();
  writeFileSync(join(data,'voice','example'),'later');
  assert.equal((await prepare(volume,env)).data,data);
  assert.equal(readFileSync(join(data,'voice','example'),'utf8'),'later');
  mkdirSync(incoming);
  await assert.rejects(prepare(volume,env),/cannot overwrite/);
});

test('missing volume content, tampering, wrong URL, credentials and mode fail closed',async t=>{
  const {env,stage,volume,incoming}=fixture(t);
  await assert.rejects(prepare(volume,env));
  await stage();
  for(const change of [{PUBLIC_DEMO:'true'},{RADIOMATE_MODE:''},{RADIOMATE_PROXY_KEY:'bad'},
    {PUBLIC_URL:'https://other.example'},{RADIOMATE_MANIFEST_SHA256:'1'.repeat(64)},
    {TOKEN_KEY:'0'.repeat(64)},{SPOON_CLIENT_SECRET:'other'}])
    await assert.rejects(prepare(volume,{...env,...change}));
  writeFileSync(join(incoming,'data','voice','example'),'bad');
  await assert.rejects(prepare(volume,env),/file mismatch/);
  assert(!existsSync(join(volume,'live')));
});

test('locked source cannot be finalized, and a preview cannot be used as live data',async t=>{
  const {env,stage,file,source,volume}=fixture(t);
  const unlock=acquireServerLock(source);
  try{
    await assert.rejects(makeBundle(env,file,'--offline'));
    await stage('--preview');
    await prepare(volume,env);
    await assert.rejects(prepare(volume,{...env,RADIOMATE_MODE:'live'}),/preview/);
  }finally{unlock()}
});

test('refuses output inside the source and fails when sealed rows cannot be opened',async t=>{
  const {env,file,source}=fixture(t);
  await assert.rejects(makeBundle(env,join(source,'bad.rmmove'),'--offline'));
  await assert.rejects(makeBundle({...env,TOKEN_KEY:'ac'.repeat(32)},file,'--offline'));
  assert(!existsSync(join(source,'server.lock')));
});
