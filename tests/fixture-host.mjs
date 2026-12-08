import {mountAssistant} from './host.js';
const instanceId='test-instance', a={id:'a',agent_id:'agent',title:'Test session A',updated_at:'2025-01-01'}, b={...a,id:'b',title:'Test session B'};
let state={connected:true,instanceId,agent:{id:'agent',name:'Test agent'},sessions:[a],sessionId:'a',messages:[],canSend:true,canCancel:false,canCreate:true};
const listeners=new Set(), patch=delta=>{state={...state,...delta};for(const fn of listeners)fn();};
function check(instance,session){if(instance!==instanceId||session!==state.sessionId)throw Error('Unscoped command');}
mountAssistant(document.querySelector('#root'),{instanceId,getSnapshot:()=>state,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},
  async send(instance,session,text){check(instance,session);patch({pending:{key:'r',input:text,text:'Test stream'},canCancel:true});},
  async cancel(instance,session,key){check(instance,session);if(key!=='r')throw Error('Wrong run');patch({pending:undefined,canCancel:false,messages:[{id:'cancel',role:'assistant',content:'Cancelled by test host'}]});},
  async createSession(instance,agent){if(instance!==instanceId||agent!=='agent')throw Error('Wrong scope');patch({sessions:[a,b],sessionId:'b',messages:[]});},
  async openSession(instance,id){if(instance!==instanceId||id!=='a')throw Error('Wrong session');patch({sessionId:id,messages:[{id:'m',role:'assistant',content:'A restored'}]});},
});
