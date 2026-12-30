// Pass only platform settings to the browser and PDF renderer.
export function isolatedLaunch(timeout:number){
  const env:Record<string,string>={}
  for(const name of ["PATH","HOME","TMPDIR","TMP","TEMP","LANG","LC_ALL","SystemRoot","WINDIR","USERPROFILE","LOCALAPPDATA"]){
    const value=process.env[name]
    if(value)env[name]=value
  }
  return {env,timeout,chromiumSandbox:true,args:[
    "--disable-background-networking","--disable-dns-prefetch",
    "--proxy-server=http://127.0.0.1:0","--proxy-bypass-list=<-loopback>"
  ]}
}
