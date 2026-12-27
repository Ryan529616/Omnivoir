// On-device transcription for the text-only CLI backends. Only normalized 16 kHz
// mono PCM is accepted. The wave header and all samples stay in process pipes.
import {spawn} from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import {config} from '../config.mjs';
import {AgentError} from './proc.mjs';

const dir = path.join(config.dataDir,'voice','whisper-1.9.2');
const exe = path.join(dir,process.platform==='win32' ? 'whisper-cli.exe' : 'whisper-cli');
const model = path.join(dir,'ggml-base-q5_1.bin');
export const hasRecognizer = () => fs.existsSync(exe) && fs.existsSync(model);
const error = () => new AgentError('voice-local','Local speech recognition unavailable');

export function transcribe({pcm,language='auto'},signal) {
  if (!hasRecognizer()) throw error();
  if (!['auto','en','ko','zh'].includes(language) || typeof pcm!=='string' || pcm.length>1360000 ||
      !/^[a-zA-Z0-9+/]+={0,2}$/.test(pcm)) throw new AgentError('input','Invalid audio');
  const audio=Buffer.from(pcm,'base64');
  if (audio.length<3200 || audio.length%2 || audio.length>960000) throw new AgentError('input','Invalid audio length');
  if (signal.aborted) throw error();
  const wav=Buffer.alloc(44);
  wav.write('RIFF');wav.writeUInt32LE(audio.length+36,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);
  wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);
  wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(audio.length,40);
  return new Promise((resolve,reject)=>{
    // With stdin and an implicit '-' output name this CLI suppresses stdout.
    // No file-output flag is enabled. An explicit base name keeps stdout active.
    const proc=spawn(exe,['-m',model,'-l',language,'-t','4','-ng','-nt','-np','-sns','-of','unused','-f','-'],
      {cwd:dir,windowsHide:true,stdio:['pipe','pipe','ignore'],timeout:35000,signal});
    let text='';
    proc.on('error',()=>reject(error()));
    proc.stdin.on('error',()=>reject(error()));
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data',s=>{if(text.length<8192)text+=s;});
    proc.once('close',code=>{
      if(code!==0)return reject(error());
      text=text.replace(/\[[^\]]{0,40}\]/g,' ').replace(/\s+/g,' ').trim().slice(0,1500);
      resolve({text});
    });
    proc.stdin.end(Buffer.concat([wav,audio]));
  });
}
