import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {sendStaticFile} from '../static-file.mjs';

test('missing static files fail before response headers are sent',()=>{
  const dir=mkdtempSync(join(tmpdir(),'radiomate-static-'));
  try{
    const calls=[],res={writeHead:(...a)=>calls.push(a),end:()=>calls.push('end')};
    assert.throws(()=>sendStaticFile(res,join(dir,'missing'),{}),e=>e.status===404&&!e.message.includes(dir));
    assert.equal(calls.length,0);
    const file=join(dir,'page.html');writeFileSync(file,'hello');
    let body;res.end=data=>{body=data;};
    sendStaticFile(res,file,{'Content-Type':'text/html'});
    assert.deepEqual(calls,[[200,{'Content-Type':'text/html'}]]);
    assert.equal(body.toString(),'hello');
  }finally{rmSync(dir,{recursive:true,force:true});}
});
