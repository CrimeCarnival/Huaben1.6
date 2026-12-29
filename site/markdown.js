import { marked } from 'marked'
import DOMPurify from 'dompurify'

export function markdown(source){
  const content=DOMPurify.sanitize(marked.parse(source,{breaks:true}),{
    RETURN_DOM_FRAGMENT:true,
    ALLOWED_TAGS:['h1','h2','h3','h4','p','blockquote','hr','strong','b','i','em','ul','ol','li','br','a','img','pre','code','del','table','th','tr','tbody','thead','td'],
    ALLOWED_ATTR:['src','href','alt','title']
  })
  for(const a of content.querySelectorAll('a')){
    if(!/^https:\/\//i.test(a.getAttribute('href'))) a.removeAttribute('href')
    a.target='_blank'
    a.rel='noopener noreferrer'
  }
  for(const img of content.querySelectorAll('img')){
    if(!/^(https:\/\/|\/api\/files\/)/i.test(img.getAttribute('src'))) img.remove()
    img.referrerPolicy='no-referrer'
    img.loading='lazy'
  }
  return content
}
