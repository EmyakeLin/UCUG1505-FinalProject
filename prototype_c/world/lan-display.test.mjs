import test from 'node:test';
import assert from 'node:assert/strict';
import {createDisplayFrames} from './lan-display.js';

function sample(roundId,x,elapsed,heading=0){
  const pose={x,z:0,heading};
  return {roundId,rate:1,boxes:[],sample:{},game:{elapsed,actionElapsed:elapsed*16,
    ball:{...pose},residents:[{id:'r1',...pose}],entities:[{id:'g1',kind:'grazer',...pose}]}};
}

test('the display animates received poses without changing authoritative samples',()=>{
  const frames=createDisplayFrames(),a=sample('one',2,5,Math.PI-.1),b=sample('one',4,6,-Math.PI+.1);
  const game=frames.receive(a,0).game;
  frames.receive(b,100);
  const middle=frames.read(150);
  assert.equal(middle.game,game);
  for(const actor of [game.ball,game.residents[0],game.entities[0]]){
    assert.equal(actor.x,3);
    assert.ok(Math.abs(actor.heading-Math.PI)<1e-9);
  }
  assert.equal(game.elapsed,5.5);
  assert.equal(game.actionElapsed,88);
  assert.equal(a.game.ball.x,2);assert.equal(b.game.ball.x,4);
  assert.equal(frames.read(800).game.ball.x,4);
});

test('a late connection, a new round and a final state display their actual poses immediately',()=>{
  const frames=createDisplayFrames(),one=frames.receive(sample('one',1,4),0).game;
  assert.equal(frames.receive(sample('one',8,11),1200).game.ball.x,8);
  const next=frames.receive(sample('two',-3,0),1240).game;
  assert.notEqual(next,one);assert.equal(next.ball.x,-3);
  const end=sample('two',5,2);end.game.ended=true;
  assert.equal(frames.receive(end,1340).game.ball.x,5);
  assert.equal(frames.read(1400).game.elapsed,2);
});
