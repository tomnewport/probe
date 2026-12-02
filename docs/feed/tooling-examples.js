// Code-mode orchestration examples. Pass the current tools object; no credentials belong in this file.
// Read this as an example in functions.exec; ordinary Node cannot call connector tools without a host bridge.
export async function pushFiles(tools, files, message) {
return (async()=>{

for (let attempt=0;attempt<2;attempt++) {
  const headResult=await tools.mcp__codex_apps__github_fetch({url:"https://api.github.com/repos/tomnewport/probe/commits?sha=art%2Ffeed-pilot-01&per_page=1"});
  let envelope=headResult.structuredContent;while(envelope?.structuredContent)envelope=envelope.structuredContent;
  if(!envelope?.content)throw new Error("Cannot read the pilot branch tip");
  const head=JSON.parse(envelope.content)[0];
  const tree=await tools.mcp__codex_apps__github_create_tree({repository_full_name:"tomnewport/probe",base_tree_sha:head.commit.tree.sha,tree_elements:Object.entries(files).map(([path,value])=>typeof value==="string"?{path,mode:"100644",type:"blob",content:value}:{path,mode:"100644",type:"blob",sha:value.blobSha})});
  if(tree.isError)throw new Error("Could not create the checkpoint tree");
  const commit=await tools.mcp__codex_apps__github_create_commit({repository_full_name:"tomnewport/probe",parent_sha:head.sha,tree_sha:tree.structuredContent.sha,message});
  if(commit.isError)throw new Error("Could not create the checkpoint commit");
  const update=await tools.mcp__codex_apps__github_update_ref({repository_full_name:"tomnewport/probe",branch_name:"art/feed-pilot-01",expected_sha:head.sha,sha:commit.structuredContent.sha});
  if(!update.isError&&update.structuredContent?.success)return {commit:commit.structuredContent.sha,tree:tree.structuredContent.sha};
}
throw new Error("Branch changed during checkpoint; refresh before retrying");

})()
}

export async function uploadVerifiedBlob(tools, localPath, byteLength, expectedSha) {

return (async()=>{
 const chunkSize=65535,count=Math.ceil(byteLength/chunkSize),chunks=[];
 const quote=value=>"'"+value.replace(/'/g,"'\\''")+"'";
 for(let start=0;start<count;start+=4){
  const results=await Promise.allSettled(Array.from({length:Math.min(4,count-start)},(_,j)=>{
   const offset=(start+j)*chunkSize,bytes=Math.min(chunkSize,byteLength-offset);
   return tools.exec_command({cmd:"python3 - "+quote(localPath)+" "+offset+" "+bytes+" <<'PY'\nimport base64,sys\nwith open(sys.argv[1],'rb') as f:\n    f.seek(int(sys.argv[2]))\n    print(base64.b64encode(f.read(int(sys.argv[3]))).decode())\nPY",max_output_tokens:100000});
  }));
  for(let j=0;j<results.length;j++){
   const r=results[j];if(r.status!=="fulfilled"||r.value.exit_code!==0)throw new Error("Could not read video chunk");
   const b64=r.value.output.trim(),bytes=Math.min(chunkSize,byteLength-(start+j)*chunkSize);
   if(b64.length!==4*Math.ceil(bytes/3)||!(/^[A-Za-z0-9+/]+={0,2}$/).test(b64))throw new Error("Binary transfer truncated");
   chunks.push(b64);
  }
 }
 const r=await tools.mcp__codex_apps__github_create_blob({repository_full_name:"tomnewport/probe",encoding:"base64",content:chunks.join("")});
 if(r.isError||r.structuredContent?.sha!==expectedSha)throw new Error("Video blob failed verification");
 return r.structuredContent.sha;
})()

}
