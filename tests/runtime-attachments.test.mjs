import assert from 'node:assert/strict';
import test from 'node:test';
import {acceptFiles, attachmentLimits, checkedTurn, composerSource, prepareTurn} from '../.test-build/composer.js';
const base={attachmentBytes:4096,imageBytes:1024*1024,skills:[]};
const caps={...base,maxAttachments:5,maxImages:3,totalAttachmentBytes:12};
const picture=(n)=>new File([new Uint8Array(n).fill(n)],'image.png',{type:'image/png'});
const files=[picture(3),new File(['一'],'note.txt',{type:'text/plain'}),picture(2),picture(4)];
const source=limits=>composerSource(limits,[],{id:'s',agent_id:'a'});
const draft={files,references:[]};
test('the current runtime admits an ordered mixed batch and accounts for UTF-8 and Base64 padding',async()=>{
  const c=source(caps);
  assert.deepEqual(acceptFiles(files,[],caps),{files,error:undefined});
  const turn=await prepareTurn('inspect',draft,()=>c);
  assert.deepEqual(turn.attachments.map(a=>a.data),['AwMD','一','AgI=','BAQEBA==']);
  assert.deepEqual(checkedTurn('inspect',turn,c,c).attachments,turn.attachments);
  const reduced=source({...caps,totalAttachmentBytes:11});
  assert.throws(()=>checkedTurn('inspect',turn,reduced,c),/总大小/);
  assert.throws(()=>checkedTurn('inspect',turn,c,reduced),/总大小/);
  assert.match(acceptFiles(files,[],reduced.capabilities).error,/11 B/);
});
test('quota changes are checked after reading files and before the send',async()=>{
  for (const override of [{maxImages:2},{maxAttachments:3},{totalAttachmentBytes:11}]) {
    const c=source(caps);
    const turn=await prepareTurn('inspect',draft,()=>c);
    const changed=source({...caps,...override});
    assert.throws(()=>checkedTurn('inspect',turn,c,changed));
    assert.throws(()=>checkedTurn('inspect',turn,changed,c));
    let reads=0;
    await assert.rejects(prepareTurn('inspect',draft,()=>++reads<=2?c:changed));
  }
});
test('legacy single image support remains bounded and a zero or malformed cap cannot enable uploads',()=>{
  assert.equal(attachmentLimits(base).maxImages,1);
  assert.equal(attachmentLimits(base).maxAttachments,8);
  assert.equal(attachmentLimits(base).totalAttachmentBytes,undefined);
  const legacyLarge={...base,attachmentBytes:16*1024*1024};
  const largeText=new File([new Uint8Array(13*1024*1024).fill(65)],'large.txt',{type:'text/plain'});
  assert.equal(acceptFiles([largeText],[],legacyLarge).error,undefined);
  assert.equal(acceptFiles([picture(1),picture(2)],[],base).files.length,1);
  for (const value of [0,-1,null,'4',3.5,Infinity]) {
    assert.equal(acceptFiles([picture(1)],[],{...caps,maxImages:value}).files.length,0);
    assert.equal(acceptFiles([picture(1)],[],{...caps,maxAttachments:value}).files.length,0);
    assert.equal(acceptFiles([picture(1)],[],{...caps,totalAttachmentBytes:value}).files.length,0);
  }
});
