import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { present } from './locale.ts'
import { localDay } from './meter.ts'
import { check } from './process.ts'
import type { Inbox } from './inbox.ts'

// A version refers only to the localized, authorized phone view. A save in
// another project cannot disclose its activity or change this version.
export async function mobileView(inbox:Inbox,key:string,en:boolean,since:unknown,signal:AbortSignal) {
  const access=inbox.paired
  check(access&&access.session===key,'手机授权已失效。')
  const validate=()=>check(access===inbox.paired &&
    Date.now()<access.until,'手机授权已失效。')
  validate()
  const version=()=>[inbox.w.store.tick,localDay(),access.remaining].join('/')
  const read=async()=>{
    const view=present('view',await inbox.mobile('view',{},key),en)
    validate()
    return {...view,cursor:createHash('sha256').update(JSON.stringify(view)).digest('base64url')}
  }
  let rev=version()
  const first=await read()
  if(since!==first.cursor)return first
  validate()
  check((access.waiting||0)<4,'手机连接过多，请关闭多余页面后重试。')
  access.waiting=(access.waiting||0)+1
  try{
    const end=Date.now()+12000
    while(Date.now()<end){
      await sleep(300,undefined,{signal})
      validate()
      const current=version()
      if(rev===current)continue
      rev=current
      const next=await read()
      if(next.cursor!==since)return next
    }
    return {unchanged:true}
  }finally{access.waiting--}
}
