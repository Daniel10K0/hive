
let last='',busy=false,again=false
async function push(){
 if(busy){again=true;return}
 busy=true
 try{
  const alerts=JSON.parse(localStorage.getItem('gt-library-alerts')||'{}')
  const times=JSON.parse(localStorage.getItem('gt-library-timers')||'{}')
  const data={enabled:alerts.enabled===true,off:alerts.off,volume:alerts.volume,times:Array.from({length:8},(_,i)=>times[i]||0)}
  const key=JSON.stringify(data)
  if(key!==last){
   const ok=await chrome.runtime.sendMessage({type:'configure',data})
   if(!ok)throw Error()
   last=key
   document.documentElement.dataset.hiveExtension='ready'
   window.dispatchEvent(new Event('hive-extension'))
  }
 }catch{
  last=''
  again=false
  if(document.documentElement.dataset.hiveExtension){delete document.documentElement.dataset.hiveExtension;window.dispatchEvent(new Event('hive-extension'))}
 }finally{busy=false;if(again){again=false;queueMicrotask(push)}}
}
window.addEventListener('hive-sync',push)
window.addEventListener('storage',push)
window.addEventListener('pageshow',push)
setInterval(push,5000)
push()

