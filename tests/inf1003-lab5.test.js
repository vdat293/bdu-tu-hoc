import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import express from 'express';
import { once } from 'node:events';
import { BduIdentityService } from '../backend/src/services/bdu-identity.service.js';
import { registerLab5 } from '../backend/src/modules/learning/lab5/routes.js';
import { query, closeDatabase } from '../backend/src/db/database.js';
import * as lab from '../backend/src/modules/learning/lab5/service.js';

test('single download has CRLF, all modules, no server secrets or external launcher dependencies', async () => {
  const file = await lab.launcher('https://example.com');
  assert.match(file, /^@echo off\r\n/);
  assert.doesNotMatch(file, /(?<!\r)\n|__BDU_ORIGIN__|__PROMPT__|INF1003_AI_ENCRYPTION_KEY|deploy\.py|bdu_network\.py/);
  assert.match(file, /function New-Link/);
  assert.match(file, /function Get-AppPatch/);
  assert.doesNotMatch(file, /__MODULUS__|__TICKET__|__VERSION__/);
  await assert.rejects(lab.patch('0'.repeat(64), 1), {status:401});
  await assert.rejects(lab.launcher("https://bad';exit"), { status: 503 });
});

test('Windows PowerShell runs offline deployment fixtures', {skip: process.platform !== 'win32'}, async () => {
  const work = await mkdtemp(path.join(os.tmpdir(), 'BDU bài 5 '));
  try {
    const bat = path.join(work,'BDU-Deploy.bat');
    await writeFile(bat,await lab.launcher('https://example.com'));
    const {version,signature}=JSON.parse(await readFile(new URL('../backend/src/modules/learning/lab5/release.json',import.meta.url),'utf8'));
    await writeFile(path.join(work,'patch.json'),JSON.stringify({version, signature,body:Buffer.from(await lab.appSource()).toString('base64')}));
    const result = spawnSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',
      path.resolve(import.meta.dirname,'lab5-offline.ps1'),bat],{encoding:'utf8',timeout:60000,
      env: { ...process.env, PSModulePath: path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/Modules') }});
    assert.equal(result.status,0,result.stdout + result.stderr);
  } finally { await rm(work,{force:true,recursive:true}); }
});

test('device, access control, encrypted secrets, concurrent reservations and revocation', {
  skip: process.env.NODE_ENV !== 'test' || !process.env.BDU_TEST_DATABASE_URL
}, async t => {
  const mssv='TEST_INF1003_LAB5';
  const key='sk-mocked-lab5-only';
  process.env.INF1003_AI_ENCRYPTION_KEY=randomBytes(32).toString('base64');
  const cipher=lab.seal(key);
  assert.notEqual(cipher,lab.seal(key));
  assert.equal(lab.unseal(cipher),key);
  const tampered=Buffer.from(cipher,'base64');
  tampered[14]^=1;
  assert.throws(() => lab.unseal(tampered.toString('base64')));
  const original=(await query('SELECT * FROM inf1003_ai_config')).rows[0];
  assert.equal(original.secret,null,'Use an empty disposable test DB');
  t.after(async () => {
    await lab.revoke();
    await query('DELETE FROM inf1003_ai_usage WHERE mssv=$1',[mssv]);
    await query('DELETE FROM student_courses WHERE mssv=$1',[mssv]);
    await query('DELETE FROM students WHERE mssv=$1',[mssv]);
    await lab.saveSettings(original);
    await closeDatabase();
  });
  await query(`INSERT INTO students(mssv,full_name,course_synced_at) VALUES ($1,'Test','2026-01-01')`,[mssv]);
  await query(`INSERT INTO courses(normalized_code,display_code,name) VALUES ('INF1003','INF1003','Lab') ON CONFLICT DO NOTHING`);
  await query(`INSERT INTO student_courses(mssv,course_id,semester_code,semester_name,has_final_grade,last_seen_at)
    SELECT $1,id,'20261','Test',FALSE,'2026-01-01' FROM courses WHERE normalized_code='INF1003'`,[mssv]);
  await assert.rejects(lab.checkLesson('OUTSIDER'),{status:403});
  await lab.checkLesson(mssv);
  const router=express.Router();
  registerLab5(router,(_req,res)=>res.sendStatus(403));
  const app=express();
  app.use(express.json());
  app.use('/api',router);
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  t.mock.method(BduIdentityService,'resolveVerifiedMssv',async header => header ? mssv : 'OUTSIDER');
  const download=origin+'/api/learning/courses/INF1003/guides/bai-5/download';
  assert.equal((await fetch(download)).status,403);
  assert.equal((await fetch(origin+'/api/admin/inf1003/ai')).status,403);
  const response=await fetch(download,{headers:{authorization:'Bearer allowed'}});
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-disposition'),/BDU-Deploy\.bat/);
  const installed=await response.text();
  assert.equal(installed,await lab.launcher(origin));
  const ticket=installed.match(/\$updateTicket='([a-f0-9]{64})'/)[1];
  const updates=download.replace(/download$/,'updates');
  const post=(version,token)=>fetch(updates,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({version})});
  assert.equal((await post(1,'0'.repeat(64))).status,401);
  const update=(await (await post(1,ticket)).json()).data;
  assert.equal(Buffer.from(update.body,'base64').toString(),await lab.appSource());
  assert.deepEqual((await (await post(update.version,ticket)).json()).data,{version:update.version});
  await assert.rejects(lab.startDevice(),{status:503});
  const settings=await lab.saveSettings({apiKey:key,model:'deepseek-flash',enabled:true,student_limit:1,daily_limit:2});
  assert.ok(settings.configured && !settings.secret);
  const {device,code}=await lab.startDevice();
  assert.ok((await lab.poll(device)).pending);
  await lab.approve(mssv,code);
  await assert.rejects(lab.approve(mssv,code),{status:400});
  const {token}=await lab.poll(device);
  await assert.rejects(lab.poll(device),{status:400});
  const saved=(await query('SELECT * FROM inf1003_devices WHERE mssv=$1',[mssv])).rows;
  for(const value of [device,token,code]) assert.ok(!JSON.stringify(saved).includes(value));
  t.mock.method(globalThis,'fetch',async (url,opts) => {
    assert.equal(url,'https://api.deepseek.com/chat/completions');
    assert.equal(opts.headers.Authorization,'Bearer '+key);
    return Response.json({usage:{total_tokens:17},choices:[{message:{content:'{"port":8000,"shell":"bad"}'}}]});
  });
  const results=await Promise.allSettled([lab.analyze(token,'example'),lab.analyze(token,'example')]);
  assert.deepEqual(results.find(x=>x.status==='fulfilled').value,{port:8000});
  assert.equal(results.find(x=>x.status==='rejected').reason.status,429);
  assert.equal((await lab.overview()).usage[0].tokens,'17');
  await lab.revoke();
  await assert.rejects(lab.analyze(token,'example'),{status:503});
});
