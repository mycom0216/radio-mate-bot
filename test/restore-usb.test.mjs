import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {sealArchive,openArchive} from '../tools/restore-usb.mjs';

test('USB restore accepts either the separate recovery file or the original server key',()=>{
  const source=randomBytes(50000),secret=randomBytes(32).toString('hex');
  const {archive,recoveryKey}=sealArchive(source,secret);
  assert.deepEqual(openArchive(archive,secret,'--token'),source);
  assert.deepEqual(openArchive(archive,recoveryKey,'--key'),source);
  assert.notEqual(recoveryKey,secret);
  assert.throws(()=>openArchive(archive.subarray(0,-1),secret,'--token'));
  assert.throws(()=>openArchive(archive,'','--key'));
});
