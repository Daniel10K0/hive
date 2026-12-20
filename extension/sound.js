
let ctx
chrome.runtime.onMessage.addListener((m,s,reply)=>{
 if(m.type!=='ring')return
 ctx??=new AudioContext()
 ctx.resume().then(()=>{
 const t=ctx.currentTime,meter=ctx.createAnalyser()
 meter.connect(ctx.destination)
 ;[659.25,880,1318.51,880,1318.51].forEach((hz,i)=>{
  const at=t+[0,.14,.29,.85,1.02][i],o=ctx.createOscillator(),g=ctx.createGain()
  o.frequency.value=hz
  g.gain.setValueAtTime(0,at)
  g.gain.linearRampToValueAtTime(.42*m.volume/100,at+.013)
  g.gain.exponentialRampToValueAtTime(.0001,at+.58)
  o.connect(g).connect(meter);o.start(at);o.stop(at+.6)
 })
 const samples=new Float32Array(meter.fftSize)
 let attempts=0
 function verify(){
  meter.getFloatTimeDomainData(samples)
  const signal=samples.some(v=>Math.abs(v)>.0001)
  if(signal||++attempts>=8)reply(signal)
  else setTimeout(verify,40)
 }
 setTimeout(verify,70)
 setTimeout(()=>meter.disconnect(),2000)
 },()=>reply(false))
 return true
})

