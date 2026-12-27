import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import {config} from '../config.mjs';
import {AgentError} from './proc.mjs';

const dir=path.join(config.dataDir,'voice','supertonic-2');
const exe=path.join(dir,'runtime',process.platform==='win32'?'Scripts/python.exe':'bin/python');
const script=fileURLToPath(new URL('./synthesize.py',import.meta.url));
export const hasSpeaker=()=>[exe,script,path.join(dir,'onnx/vocoder.onnx'),path.join(dir,'voice_styles/F1.json')].every(f=>fs.existsSync(f));
const failure=()=>new AgentError('voice-local','Local speech synthesis unavailable');
let worker, idle, queue=Promise.resolve();

// Serialize requests across windows. Never pass private text in argv or on disk.
function speak(input,signal){
  if(signal.aborted || !hasSpeaker())throw failure();
  clearTimeout(idle);
  if(!worker){
    const child=worker=spawn(exe,['-I','-B',script],{cwd:dir,windowsHide:true,stdio:['pipe','pipe','ignore'],
      env:{...process.env,HF_HUB_OFFLINE:'1'}});
    const lost=()=>{if(worker===child)worker=null;};
    child.once('exit',lost);child.on('error',lost);child.stdin.on('error',()=>child.kill());
    child.stdout.setEncoding('ascii');
  }
  const child=worker;
  return new Promise((resolve,reject)=>{
    let data='';
    const timer=setTimeout(fail,25000);
    function clear(){
      clearTimeout(timer);signal.removeEventListener('abort',fail);
      child.stdout.off('data',read);child.off('close',fail);child.off('error',fail);
    }
    function fail(){
      clear();if(worker===child)worker=null;child.kill();reject(failure());
    }
    function read(chunk){
      data+=chunk;
      if(data.length>7200000)return fail();
      if(!data.endsWith('\n'))return;
      clear();idle=setTimeout(()=>{if(worker===child){worker=null;child.stdin.end();}},90000).unref();
      if(data.startsWith('UklG'))resolve({wav:data.trim()});else reject(failure());
    }
    signal.addEventListener('abort',fail,{once:true});
    child.once('close',fail);child.once('error',fail);child.stdout.on('data',read);
    child.stdin.write(JSON.stringify(input)+'\n');
  });
}

export async function synthesize({lang,text},signal){
  if(!['en','ko'].includes(lang)||typeof text!=='string'||!text.trim()||text.length>180)
    throw new AgentError('input','Invalid speech fragment');
  const job=queue.then(()=>speak({lang,text},signal));
  queue=job.catch(()=>{});
  return job;
}
