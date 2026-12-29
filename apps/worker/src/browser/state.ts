import type { Locator, PageElement } from "@ghostqa/contracts"
import type { Page } from "playwright"
import { Blocked, safeUrl, scrub } from "./transport"

export function locate(page:Page,l:Locator){
  switch(l.by){
    case "testId":return page.getByTestId(l.value)
    case "label":return page.getByLabel(l.value,{exact:true})
    case "placeholder":return page.getByPlaceholder(l.value,{exact:true})
    case "text":return page.getByText(l.value,{exact:true})
    case "role":
      if(!/^(link|button|textbox|checkbox|radio|combobox|heading|searchbox)$/.test(l.value))throw new Blocked()
      return page.getByRole(l.value as Parameters<Page["getByRole"]>[0],{name:l.name,exact:true})
    case "css":
      if(!/^#[\w-]+$/.test(l.value))throw new Blocked()
      return page.locator(l.value)
  }
}
export async function elements(page:Page){
  const out:PageElement[]=[]
  for(const tag of ["a","button","input","select","textarea"] as const){
    const group=page.locator(tag)
    const count=Math.min(30,await group.count())
    for(let i=0;i<count;i++){
      const el=group.nth(i)
      if(!await el.isVisible())continue
      const attr=async (k:string)=>await el.getAttribute(k)??""
      const inputType=(await attr("type")).toLowerCase()
      const type=tag==="a"?"link":inputType==="checkbox"||inputType==="radio"?inputType:tag
      const test=await attr("data-testid"), id=await attr("id"), placeholder=await attr("placeholder")
      let label=await attr("aria-label")
      if(!label && (tag==="a"||tag==="button"))label=await el.innerText()
      if(!label && /^[\w-]+$/.test(id))label=await page.locator('label[for="'+id+'"]').first().textContent({timeout:100}).catch(()=>"")??""
      if(!label)label=await el.locator("xpath=ancestor::label[1]").textContent({timeout:100}).catch(()=>"")??""
      label=label.trim()
      const choices:Locator[]=[]
      if(test)choices.push({by:"testId",value:test})
      if(label && (type==="link"||type==="button"))choices.push({by:"role",value:type,name:label})
      if(label)choices.push({by:"label",value:label})
      if(placeholder)choices.push({by:"placeholder",value:placeholder})
      if(/^[a-zA-Z][\w-]*$/.test(id))choices.push({by:"css",value:"#"+id})
      for(const locator of choices){
        if(scrub(locator.value)!==locator.value||scrub(locator.name??"")!==(locator.name??""))continue
        if(await locate(page,locator).and(el).count()!==1||await locate(page,locator).count()!==1)continue
        const element:PageElement={id:tag+"-"+i,type,label:scrub(label||placeholder||test),locator,required:await el.getAttribute("required")!==null}
        if(tag==="input")element.inputType=["email","text","password","url","search","tel","radio","checkbox"].includes(inputType)?inputType:inputType?"other":"text"
        if(tag==="a"){
          try{element.href=safeUrl(new URL(await attr("href"),page.url()).href)}catch{ /* no crawl target */ }
        }
        out.push(element)
        break
      }
    }
  }
  return out
}
