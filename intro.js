(function(){
 if(sessionStorage.getItem('opening-shown'))return;
 sessionStorage.setItem('opening-shown','1');
 var overlay=document.createElement('div');overlay.id='opening-symbol';overlay.setAttribute('aria-hidden','true');
 var mark=document.createElement('img');mark.src='mark.svg';mark.alt='';overlay.appendChild(mark);document.body.appendChild(overlay);
 var close=function(){window.removeEventListener('keydown',skip,true);overlay.remove();};
 var skip=function(e){if(e.key==='Enter'||e.key==='Escape'||e.key==='Backspace'){e.preventDefault();e.stopImmediatePropagation();close();}};
 window.addEventListener('keydown',skip,true);
 overlay.addEventListener('click',close,{once:true});
 window.setTimeout(close,window.matchMedia('(prefers-reduced-motion: reduce)').matches?450:3700);
})();
