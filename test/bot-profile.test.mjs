import test from 'node:test';
import assert from 'node:assert/strict';
import {validateBotProfile} from '../bot-profile.mjs';

const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4i8AAAAASUVORK5CYII=';
test('bot profile accepts a PNG or default photo and uses the existing calling-name rules',()=>{
  assert.deepEqual(validateBotProfile({name:' 별이봇 ',avatar:png}),{name:'별이봇',avatar:png});
  assert.deepEqual(validateBotProfile({name:'메이트',avatar:''}),{name:'메이트',avatar:''});
  for(const name of ['','a','공백 이름','<script>','이름'.repeat(7)])assert.throws(()=>validateBotProfile({name,avatar:''}));
});
test('bot profile rejects external URLs, active content, malformed PNGs and excessive dimensions or bytes',()=>{
  for(const avatar of ['https://example.com/photo.png','data:image/svg+xml,<svg/>',null,png.slice(0,-8),'x'.repeat(450001)])assert.throws(()=>validateBotProfile({name:'메이트',avatar}));
  const bytes=Buffer.from(png.slice(22),'base64');bytes.writeUInt32BE(513,16);
  assert.throws(()=>validateBotProfile({name:'메이트',avatar:'data:image/png;base64,'+bytes.toString('base64')}),/512px/);
});
