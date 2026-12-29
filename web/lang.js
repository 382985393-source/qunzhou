export const en=new URLSearchParams(location.search).get('lang')==='en'
export const L=(zh,english)=>en?english:zh
export const lang=en?'en':'zh'
export const switchURL=()=>'?lang='+(en?'zh':'en')+location.hash
document.documentElement.lang=en?'en':'zh-CN'
