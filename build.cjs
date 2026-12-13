'use strict'
const fs=require('node:fs')
function bundle(read) {
  const source=name=>read(name).replace(/\r\n/g,'\n').trim()
  const css=source('studio.css')
  const html=source('batch.html')
    .replace('<script src="qr.js"></script>','')
    .replace('<link rel="stylesheet" href="studio.css">',()=>'<style>\n'+css+'\n</style>')
    .replace('<a class="logo" href="index.html">','<a class="logo" href="#workspace">')
    .replace(/<nav>.*<\/nav>/,'<small>离线门店版 · 多品接龙</small>')
    .replace(/<script src="(batch-(?:core|ui)\.js)"><\/script>/g,(_,name)=>{
      const code=(name==='batch-ui.js'?source('qr.js')+'\n':'')+source(name)
      if(/<\/script/i.test(code))throw Error('Unsafe embedded script')
      return '<script>\n'+code+'\n</script>'
    })
  if(/<script src=|stylesheet|href="[^#]/i.test(html))throw Error('External dependency remains')
  if((html.match(/<script>/g)||[]).length!==2)throw Error('Expected two scripts')
  return html+'\n'
}
module.exports=bundle
if(require.main===module){
  const B=require('./batch-core')
  const template=fs.readFileSync(__dirname+'/scan-template.html','utf8')
  fs.writeFileSync(__dirname+'/scan.html',template.replace('/* ORDER_FUNCTIONS */',()=>[B.decodeScan,B.orderForm].map(fn=>fn.toString()).join('\n')))
  fs.writeFileSync(__dirname+'/coubei.html',bundle(name=>fs.readFileSync(__dirname+'/'+name,'utf8')))
}
