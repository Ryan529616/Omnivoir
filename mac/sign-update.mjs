// Release tool only. Keep the private PEM outside the checkout and the app.
// Set OMNIVOIR_UPDATE_KEY_FILE to its absolute path. Run "init" once.
import {createHash,createPrivateKey,createPublicKey,generateKeyPairSync,sign} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {macUpdateMessage} from '../server/updates.mjs';

const [action,image]=process.argv.slice(2),file=process.env.OMNIVOIR_UPDATE_KEY_FILE;
if(!file || !path.isAbsolute(file))throw Error('Set OMNIVOIR_UPDATE_KEY_FILE to an absolute path.');
const root=fs.realpathSync(fileURLToPath(new URL('../',import.meta.url)));
const parent=fs.realpathSync(path.dirname(file));
if(parent===root || parent.startsWith(root+path.sep))throw Error('Keep the release key outside the source tree.');
if(action==='init'){
  const pair=generateKeyPairSync('ed25519');
  fs.writeFileSync(file,pair.privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600,flag:'wx'});
}
const stat=fs.lstatSync(file);
if(!stat.isFile() || stat.nlink!==1 || (stat.mode&0o077) || stat.uid!==process.getuid())
  throw Error('Use a private, owner-only signing key file.');
const secret=createPrivateKey(fs.readFileSync(file));
if(secret.asymmetricKeyType!=='ed25519')throw Error('An Ed25519 signing key is required.');
const key=Buffer.from(createPublicKey(secret).export({format:'jwk'}).x,'base64url').toString('base64');
if(action==='public'||action==='init')console.log(key);
else if(action==='sign'){
  const name=path.basename(image);
  if(!/^Omnivoir-\d+\.\d+\.\d+-mac-arm64\.dmg$/.test(name) || key!==process.env.OMNIVOIR_UPDATE_PUBLIC_KEY)
    throw Error('Unexpected image name or changed signing key.');
  const hash=createHash('sha256');
  for await(const chunk of fs.createReadStream(image))hash.update(chunk);
  const sig=sign(null,macUpdateMessage({name,sha:hash.digest('hex')}),secret);
  fs.writeFileSync(image+'.sig',sig,{flag:'wx'});
}else throw Error('Expected init, public, or sign.');
