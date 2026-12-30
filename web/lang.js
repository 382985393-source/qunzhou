export let en=new URLSearchParams(location.search).get('lang')==='en'
export let lang=en?'en':'zh'
export const L=(zh,english)=>en?english:zh
export const switchURL=()=>'?lang='+(en?'zh':'en')+location.hash
export function setLanguage(english){
  en=english
  lang=en?'en':'zh'
  document.documentElement.lang=en?'en':'zh-CN'
}
setLanguage(en)
