
const names=['King Beetle','Tunnel Bear','Coconut Crab','Stump Snail','Commando Chick','Rogue Vicious · бонус','Glue Dispenser','Star Hall · Royal Jelly','Mondo Chick','Puffshroom']
const url='https://daniel10k0.github.io/hive/#calc-timers'
let chain=Promise.resolve()
function enqueue(fn){chain=chain.catch(console.error).then(fn);return chain}
async function schedule(data){
 const now=Date.now(),next={}
 if(data?.enabled)names.forEach((name,i)=>{
  if(data.off?.includes(i))return
  const t=i===8?now+3600000-now%3600000:i===9?now+1800000-(now+900000)%1800000:data.times[i]
  if(Number.isSafeInteger(t)&&t>now&&t-now<=8*86400000)(next[t]??=[]).push(name)
 })
 const alarms=await chrome.alarms.getAll()
 for(const a of alarms)if(!next[a.name])await chrome.alarms.clear(a.name)
 for(const key of Object.keys(next))if(!alarms.some(a=>a.name===key))await chrome.alarms.create(key,{when:+key})
 await chrome.storage.local.set({data,next})
}
async function play(volume){
 if(!(await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT']})).length)
 await chrome.offscreen.createDocument({url:'audio.html',reasons:['AUDIO_PLAYBACK'],justification:'Звуковой сигнал, когда истёк таймер HiveLab'})
 return chrome.runtime.sendMessage({type:'ring',volume:Math.min(100,Math.max(1,Number(volume)||70))})
}
chrome.runtime.onMessage.addListener((m,s,reply)=>{
 if(m.type!=='configure'||!s.url?.startsWith('https://daniel10k0.github.io/hive/'))return
 enqueue(()=>schedule(m.data)).then(()=>reply(true),()=>reply(false))
 return true
})
chrome.alarms.onAlarm.addListener(a=>enqueue(async()=>{
 const {data,next}=await chrome.storage.local.get(['data','next'])
 if(!data?.enabled||!next?.[a.name])return
 const now=Date.now()
 const items=Object.entries(next).filter(([time])=>+time<=Math.max(now,+a.name)&&now-time<300000).flatMap(([,items])=>items)
 await schedule(data)
 if(!items.length)return
 const silent=await play(data.volume).catch(()=>false)
 await chrome.notifications.create('hive-'+a.name,{type:'basic',iconUrl:'icon.png',title:'HiveLab · Таймер сработал',message:items.join(', '),silent:!!silent})
}))
const restore=()=>enqueue(async()=>{const {data}=await chrome.storage.local.get('data');if(data)await schedule(data)})
chrome.runtime.onStartup.addListener(restore)
chrome.runtime.onInstalled.addListener(restore)
chrome.action.onClicked.addListener(()=>chrome.tabs.create({url}))
chrome.notifications.onClicked.addListener(id=>{chrome.notifications.clear(id);chrome.tabs.create({url})})

