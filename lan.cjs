'use strict'
// Serve only the public scan page. No shop files, form submissions or write routes.
const http=require('node:http')
const os=require('node:os')
const fs=require('node:fs')
const path=require('node:path')
const net=require('node:net')
function privateIP(ip){
  return net.isIPv4(ip)&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
}
function addresses(){
  return [...new Set(Object.values(os.networkInterfaces()).flat().filter(x=>x&&!x.internal&&privateIP(x.address)).map(x=>x.address))]
}
function createServer(){
  const page=fs.readFileSync(path.join(__dirname,'scan.html'))
  return http.createServer((req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Cache-Control','no-store')
    if(req.url!=='/scan.html'){res.writeHead(404);res.end();return}
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{Allow:'GET, HEAD'});res.end();return}
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Length':page.length})
    res.end(req.method==='HEAD'?undefined:page)
  })
}
module.exports={privateIP,createServer}
if(require.main===module){
  const list=addresses()
  const ip=process.argv[2]||(list.length===1?list[0]:null)
  if(!list.includes(ip)){
    console.error(list.length?'请选择与手机同一网络的地址，运行下列一条命令：':'未找到局域网 IPv4，请连上可信 Wi-Fi 后重试。')
    for(const addr of list)console.error('node lan.cjs '+addr)
    process.exitCode=1
  }else{
    const server=createServer()
    server.on('error',err=>{console.error('启动失败：'+err.message);process.exitCode=1})
    server.listen(4178,ip,()=>{
      console.log('在本机打开 coubei.html，展开「生成手机点单二维码」，填入：')
      console.log('http://'+ip+':4178/scan.html')
      console.log('仅提供公开点单页。请保持电脑在线，结束后按 Ctrl+C。')
    })
  }
}
