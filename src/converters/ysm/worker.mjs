import {parentPort,workerData} from 'node:worker_threads';
import {parse} from './parse.mjs';
try{parentPort.postMessage({files:await parse(workerData.bytes,workerData.format)});}
catch(e){parentPort.postMessage({error:e.message});}
