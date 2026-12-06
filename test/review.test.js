import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

test('review invalidates stale translations, isolates Astra and sends only on confirmation',async()=>{
  const elements=new Map(),calls=[];
  const $=key=>{
    if(!elements.has(key))elements.set(key,{value:'',textContent:''});
    return elements.get(key);
  };
  const modal={open:true,close(){this.open=false},addEventListener(){},removeEventListener(){}};
  const ui=vm.createContext({$,modal,modalVersion:1,crypto,esc:String,openModal(){},chat:()=>({id:1,name:'test'}),
    drafts:new Map(),sync:async()=>{},notify(){},lineStates:{},api:async(path,data)=>{
      calls.push({path,data});
      return {polish:{ko:'2명입니다.'},translate:{ja:'2名です。'},back:{ko:'2명입니다.'},message:{ok:true}}[path];
    }});
  vm.runInContext(await readFile('public/review.js','utf8'),ui);
  $('#draft').value='2명이요';
  ui.preview();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls.map(c=>c.path),['polish','translate','back']);
  assert.equal($('#deliver').disabled,false);
  $('#polished').value='3명입니다.';$('#polished').oninput();
  assert.equal($('#japanese').value,'');assert.equal($('#deliver').disabled,true);
  await $('#refresh-review').onclick();
  assert.match($('#review-status').textContent,/숫자/);
  $('#switch-model').onclick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(calls.slice(-3).every(c=>c.data.model==='astra'));
  $('#japanese').value='2名様です。';$('#japanese').oninput();
  await $('#deliver').onclick();
  assert.equal(calls.filter(c=>c.path==='message').length,0);
  await $('#refresh-review').onclick();
  assert.equal(calls.at(-1).path,'back');
  assert.equal(calls.at(-1).data.text,'2名様です。');
  await $('#deliver').onclick();
  assert.equal(calls.at(-1).path,'message');
  assert.equal(calls.at(-1).data.ja,'2名様です。');
  assert.equal(modal.open,false);
});
