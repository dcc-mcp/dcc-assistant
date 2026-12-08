// Test host. Actions change this fixture's local DOM only; never exported/shipped.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PersonalWorkbenchHeader, PersonalWorkbenchThread, type PersonalTurn } from '@dcc-mcp/personal-workbench';

function Fixture(){
  const [pending,setPending]=useState(true),[light,setLight]=useState(false),[older,setOlder]=useState(false),[action,setAction]=useState('');
  const turn: PersonalTurn={id:'turn',source:'maya',timestamp:'10:20',userText:'Inspect the mesh.',quotedText:'User selection',
    thoughtText:'Public progress note',steps:[{id:'live',status:pending?'running':'done',text:'inspect scene',file:{name:'mesh.ma'}}],
    replyMarkdown:pending?'Partial':'# Summary\n\n'+'x'.repeat(160)+'\n\n![frame](https://example.invalid/private) [inspect](dcc://scene)', streaming:pending};
  return <><PersonalWorkbenchThread currentSurface="maya" theme={light?'light':'dark'} chatSkin="graphite-dcc"
    header={<PersonalWorkbenchHeader agentDisplayName="Personal" status={pending?'running':'idle'} instanceCount={1} onToggleSidebar={()=>setAction('sidebar')}/>}
    turns={older?[{id:'older',replyMarkdown:'# Earlier'},turn]:[turn]} onLoadOlder={older?undefined:()=>setOlder(true)}
    onQuote={text=>setAction('quote: '+text)} onCopy={text=>setAction('copy: '+text)} onReport={title=>setAction('report: '+title)}/>
    <button id="finish" onClick={()=>setPending(false)}>Complete test turn</button><button id="theme" onClick={()=>setLight(!light)}>Switch test theme</button>
    <output style={{overflowWrap:'anywhere'}}>{action}</output></>;
}
createRoot(document.getElementById('mount')!).render(<Fixture/>);
