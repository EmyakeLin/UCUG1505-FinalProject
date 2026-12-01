import test from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough} from 'node:stream';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createLanExhibit} from './lan-exhibit.mjs';

test('two LAN panels share a world, the ball has one driver, and a display can join late',async t=>{
  const data=await mkdtemp(path.join(tmpdir(),'ucug-colony-test-'));
  const save=path.join(data,'world.json'),exhibit=createLanExhibit(save);
  const origin='http://exhibit.test',readers=[];
  t.after(async()=>{
    for(const res of readers)res.destroy();
    exhibit.close();await rm(data,{recursive:true,force:true});
  });
  // Drive the same request handler in memory so CI does not need loopback access.
  function request(method,route){
    const req=new PassThrough(),res=new PassThrough();
    req.method=method;req.headers={'content-type':'application/json',origin};
    res.writeHead=status=>{res.statusCode=status;};
    exhibit.handle(req,res,new URL(route,origin));assert.equal(res.statusCode??200,200);
    return {req,res};
  }
  async function subscribe(id=''){
    const {res}=request('GET','/api/exhibit/events'+(id?'?client='+id:''));
    readers.push(res);
    const first=res.read().toString().split('\n').find(line=>line.startsWith('data: '));
    return {first:JSON.parse(first.slice(6))};
  }
  async function input(client,body){
    const {req,res}=request('POST','/api/exhibit/input');
    const result=new Promise(resolve=>res.once('data',data=>resolve(JSON.parse(data))));
    req.end(JSON.stringify({client,...body}));
    return result;
  }
  const command=(client,action)=>input(client,{type:'command',action});
  const a=await subscribe('panel-a'),b=await subscribe('panel-b');
  assert.equal(b.first.roundId,a.first.roundId);
  assert.equal((await command('panel-a',{type:'priority',resource:'stone'})).ok,true);
  assert.equal((await command('panel-a',{type:'possess'})).ok,true);
  assert.equal((await command('panel-b',{type:'release'})).ok,false);
  const viewer=await subscribe();
  assert.equal(viewer.first.game.priority,'stone');
  assert.equal(viewer.first.driver,'panel-a');
  assert.ok(viewer.first.game.ball.possessed>0);
  assert.equal((await command('panel-a',{type:'release'})).ok,true);
  assert.equal((await command('panel-b',{type:'possess'})).ok,true);
  const another=await subscribe();
  assert.equal(another.first.driver,'panel-b');
  assert.equal(another.first.roundId,viewer.first.roundId);
  const pause=value=>input('panel-a',{type:'exhibit',action:{type:'pause',value}});
  await pause(true);
  const frozen=(await subscribe()).first;
  assert.equal(frozen.exhibit.paused,true);
  assert.equal(JSON.parse(await readFile(save,'utf8')).game.priority,'stone');
  await new Promise(resolve=>setTimeout(resolve,130));
  assert.equal((await subscribe()).first.game.elapsed,frozen.game.elapsed);
  await pause(false);
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.ok((await subscribe()).first.game.elapsed>frozen.game.elapsed);
  await pause(true);
  await input('panel-b',{type:'reset',roundId:a.first.roundId});
  const fresh=(await subscribe()).first;
  assert.notEqual(fresh.roundId,a.first.roundId);
  assert.equal(fresh.exhibit.paused,false);
  assert.ok(fresh.game.elapsed<1);
  assert.equal((await input('panel-a',{type:'reset',roundId:a.first.roundId})).ok,false);
});
