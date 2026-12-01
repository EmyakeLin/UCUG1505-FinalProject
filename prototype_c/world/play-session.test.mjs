import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlaySession} from './play-session.mjs';

test('several readers see the same clock and a camera movement starts the fast slowdown',t=>{
  let now=Date.now();
  t.mock.method(Date,'now',()=>now);
  const session=createPlaySession();
  assert.equal(session.rate,30);
  session.onObjectPlaced();
  assert.equal(session.readExhibit().target,30);
  session.onSceneChange();
  assert.equal(session.readExhibit().target,1);
  now+=500;session.advancePlay();
  assert.equal(session.rate,15.5);
  const elapsed=session.state.elapsed;
  session.advancePlay();session.snapshot();
  assert.equal(session.state.elapsed,elapsed);
  now+=500;session.advancePlay();
  assert.equal(session.rate,1);
});

test('an in-flight physical simulation drop survives restoration and creates exactly one site',t=>{
  let now=Date.now();
  t.mock.method(Date,'now',()=>now);
  const first=createPlaySession();
  const drop={type:'drop',shape:'monolith',x:-15,z:-9};
  assert.equal(first.command(drop).ok,true);
  assert.equal(first.command(drop).ok,false);
  now+=1200;first.advancePlay();
  const resumed=createPlaySession(JSON.parse(JSON.stringify(first.snapshot())));
  const atDrop=()=>resumed.state.entities.filter(e=>e.kind==='monolith'&&e.x===drop.x&&e.z===drop.z);
  now+=1799;resumed.advancePlay();
  assert.equal(atDrop().length,0);
  assert.equal(resumed.boxes.length,1);
  now+=1;resumed.advancePlay();resumed.advancePlay();
  assert.equal(atDrop().length,1);
  assert.equal(resumed.boxes.length,0);
});
