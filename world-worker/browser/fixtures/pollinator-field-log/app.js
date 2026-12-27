const KEY='pollinator-field-log-v1';
const form=document.querySelector('#log-form');
const entries=document.querySelector('#entries');
function load(){try{return JSON.parse(localStorage.getItem(KEY)||'[]')}catch{return []}}
function render(){const items=load();entries.replaceChildren();if(!items.length){const p=document.createElement('p');p.className='empty';p.textContent='No visits logged yet.';entries.append(p);return}items.forEach(item=>{const article=document.createElement('article');article.className='entry';const h=document.createElement('h3');h.textContent=`${item.patch} — ${item.date} at ${item.time}`;const p=document.createElement('p');p.textContent=`${item.minutes} min · ${item.visits===''?'count uncertain':`${item.visits} visits`}${item.notes?` · ${item.notes}`:''}`;article.append(h,p);entries.append(article)})}
form.addEventListener('submit',event=>{event.preventDefault();const data=Object.fromEntries(new FormData(form));const items=load();items.unshift(data);try{localStorage.setItem(KEY,JSON.stringify(items));form.reset();form.elements.minutes.value='5';render()}catch{alert('Could not save in this browser. Check available local storage.')}});
document.querySelector('#clear').addEventListener('click',()=>{if(confirm('Clear all pollinator visit notes saved on this device?')){localStorage.removeItem(KEY);render()}});
render();