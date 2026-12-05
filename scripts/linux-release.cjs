// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const {spawnSync}=require('node:child_process');
async function main(){
 if(process.platform!=='linux'||process.arch!=='x64')throw new Error('Build Linux x64 distributions on a native Linux x64 runner/container so the native model libraries match the target.');
 if(process.argv.slice(2).some(arg=>arg!=='--x64'))throw new Error('Only the Linux x64 target is supported.');
 const env={...process.env,ONNXRUNTIME_NODE_INSTALL:'skip'};
 const renderer=spawnSync('npm',['run','build:renderer'],{stdio:'inherit',env});if(renderer.status!==0)throw new Error('Renderer build failed.');
 await require('electron-builder').build({targets:require('electron-builder').Platform.LINUX.createTarget(['AppImage','tar.gz'],require('electron-builder').Arch.x64),config:{npmRebuild:false},publish:'never'});
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={main};
