/**
 * The tracking snippet (t.js), built from the AI source list (AT-004) so the
 * snippet counts exactly what the Google Analytics sync counts, the same
 * way: a referrer host that is a listed host or one of its subdomains, else
 * a utm_source tag matched the same way (ChatGPT adds utm_source=chatgpt.com
 * to its links). A source with a referrerPath (Bing's /ck/a, its Copilot
 * answers) counts only when the referrer carries that path.
 *
 * It sends the source's key, not the host it saw, so chat.openai.com and
 * chatgpt.com are stored as one engine, and the list's version, stored with
 * the visit. The landing URL goes whole: the server reads a surface from its
 * utm_medium (ChatGPT Shopping's feed links, #1283), so the snippet needn't
 * know the surfaces, and a cached older copy of it counts them too.
 *
 * It also sends the landing page's HTTP status as the browser saw it, for
 * Broken AI links (AT-012): st, from the navigation entry, or 0 where the
 * browser doesn't report one (Safari); then nf is 1 when the page's title
 * reads "404" or "not found". With a 2xx, nf is 1 only when the title is
 * the not-found page's own ("404", "Page not found | Acme"): a single-page
 * app answers every path with 200 and shows its own not-found route (a soft
 * 404), while "How we fixed our 404s" is an ordinary page. Both patterns are
 * English only: "Seite nicht gefunden" reads as a working page.
 *
 * The visit's beacon goes at once, as it always has, so the visits counted
 * don't depend on the page loading. Such an app sets its title later, so
 * when the title didn't read not found, the snippet reads it again a moment
 * after load and, if it now does, sends k: "nf" for the address it landed
 * on: the server marks that visit's pageview, it doesn't count another
 * (gkhngyk on #1247).
 *
 * Conversions (CE-017, 00286), only on a brand that turned them on and
 * installed the tag with data-c="1": everything above stays as it was
 * without it, and nothing is kept in the browser. With it, a visitor who
 * came from an AI assistant gets a random id (ansvisor_v in localStorage,
 * with the first AI visit: source, page and time), and the snippet sends
 * the pages they go on to (k: "pv"), the forms they send and the site's
 * own ansvisor('conversion', …) calls (k: "cv"), each with that first
 * visit, for 30 days from it (first touch). The id is kept only once the
 * site says the visitor agreed (data-consent="wait", the default):
 * ansvisor('consent', 'granted'), or Google Consent Mode granting
 * analytics_storage in an update, or in a default on the page before t.js
 * that names no region (a regional default, "denied in the EU", can't say
 * which this visitor got; a default after t.js only ever pauses). An id
 * kept earlier says the visitor agreed then, on the pages after.
 * Until then events wait on the page; ansvisor('consent', 'denied'), or a
 * Consent Mode update taking analytics_storage back, deletes the stored id
 * and what waited, and a default that denies it only pauses. The page keeps
 * the id in memory, so a grant later on it (a banner pushing "denied" until
 * the visitor chooses, a visitor changing their mind) still keeps the AI
 * landing. Calls queued before t.js run consent first, so a queued
 * "denied" comes before anything is sent. data-consent="always" keeps it at
 * once, for a site whose own banner covers it, unless Consent Mode says
 * otherwise. Pages go without their query string, forms without anything
 * typed in them; an id past its 30 days is deleted. A visitor it doesn't
 * follow (no AI visit, no id kept) gets no hooks: no dataLayer made, no
 * wrapped push or pushState, no submit listener (but for the survey below,
 * only with data-s="1"); and the hooks it adds never stop the site's own
 * push or route change.
 *
 * Forms: one with an email field counts as a signup once per page, unless
 * it says otherwise (data-ansvisor-goal="demo", "newsletter"…) or opts out
 * (data-ansvisor="off"); one with a password field counts only as a signup
 * (autocomplete="new-password"), not as a login, or when it says its goal.
 * Not seen: forms in another iframe or a shadow root, form.submit() from
 * script, posts without a form, and journeys across subdomains (storage is
 * per origin). ansvisor() may be called before t.js loads (from GTM, say)
 * through the queue stub:
 * window.ansvisor = window.ansvisor || function () { (ansvisor.q = ansvisor.q || []).push(arguments) };
 *
 * The site's own events (00619), for a visitor it follows, with the same
 * consent as the rest (k: "cv", each waits on the page like a call):
 *   * its Google Analytics / Tag Manager events, read from dataLayer as the
 *     site pushes them (gtag('event', …) pushes there too) and from what
 *     was queued before t.js: a GA4 purchase is an order (o: "analytics")
 *     with its value and currency, sent only with its transaction_id (as
 *     ref, which the server keeps only as a hash) and once a page for each
 *     id; a generate_lead is a signup form, once a page. Never its items or
 *     anything about the customer. Other events are left alone.
 *   * forms embedded from another site (o: "embed"), from the vendor's own
 *     message to the page, its origin checked: a Typeform sent (form-submit,
 *     from typeform.com) and a HubSpot form sent (hsFormCallback's
 *     onFormSubmitted from the page itself or HubSpot, or the new forms'
 *     hs-form-event:on-submission:success) count as a signup, a Calendly
 *     meeting booked (calendly.event_scheduled, from calendly.com) as a
 *     demo, each once a page. The embed's frame or an element around it may
 *     name its goal and label (data-ansvisor-goal, data-ansvisor-label) or
 *     opt out (data-ansvisor="off"), as a form does. Never what was typed:
 *     the messages' data isn't read.
 * The server counts one customer once: by an order's id, and the site's
 * own call, form or Shopify order wins (site-events.js).
 *
 * The thank-you survey (00613), only on a tag with conversions that also
 * says data-s="1" (data-c="1" data-s="1"): without it everything above
 * stays as it was, so a site that didn't turn the survey on sends and keeps
 * nothing more. With it, after a conversion from the site's own call or a
 * form it caught, by any visitor (not only those it follows: the submit
 * listener is added for them too), the snippet asks whether the brand still
 * has the survey on (k: "sq", carrying the site's origin and its
 * <html lang>, nothing else) and shows the card only when the answer is
 * { survey: true }, which brings the card's words in that language (English
 * when it has none), so the snippet carries no dictionary. A beacon's
 * answer can't be read, hence this one fetch. A form usually leaves the page before the
 * answer comes back, so the conversion is noted for the tab first
 * (ansvisor_sq in sessionStorage, no id: its goal, value, currency and
 * page), and the next page asks within 10 minutes; a card shown less than 5
 * seconds before the page was left shows again there. The note goes once
 * the card is closed or the answer is no. The card is small, in the corner,
 * unbranded, with the answers in a new order each time (Other last); it
 * never takes focus, Esc closes it. A browser that saw it isn't asked again for 90 days
 * (ansvisor_s in localStorage: the time it showed, nothing else). An answer
 * goes as k: "sv" with the conversion and, when the browser had an AI first
 * visit, its source; the visitor's id with it only when it is kept (their
 * consent), else a random one for this answer alone.
 *
 * Plain ES5 apart from URL / URLSearchParams, as before: it runs on the
 * customer's pages, in whatever browser their visitors have.
 *
 * Test mode (00615), how the site's owner checks conversions from the Test
 * link in Settings: a page opened with ansvisor_test=1 in its address, on a
 * tag with conversions, follows this browser for the tab's session as if it
 * came from an AI assistant (its pages, forms and calls), and marks all it
 * sends as a test (test: 1). The visit's beacon never goes, so a test is
 * never an AI visit, and the server stores none of it as a journey or a
 * survey answer (the card may show): only the brand's latest test. Consent
 * works as above, but the test's state (a test id and its first page,
 * ansvisor_t) is kept in sessionStorage, gone with the tab, never as the
 * 30-day id in localStorage.
 */

import { AI_SOURCES, AI_SOURCES_VERSION } from './ai-sources.js';
import { CONVERSION_GOALS } from './traffic-events.js';
import { SURVEY_ANSWERS, SURVEY_QUIET_DAYS } from './traffic-survey.js';

/** The list in the snippet's compact shape: k key, h hosts, a aliases, p referrer path, u 0 = not by utm. */
export function snippetSources() {
  return AI_SOURCES.map((source) => ({
    k: source.key,
    h: source.hosts,
    a: source.aliases,
    ...(source.referrerPath ? { p: source.referrerPath } : {}),
    ...(source.utm === false ? { u: 0 } : {}),
  }));
}

export function buildTrackingScript() {
  return `(function(){
if(window.__at)return;
var S=${JSON.stringify(snippetSources())},V=${JSON.stringify(AI_SOURCES_VERSION)};
var r=document.referrer,h="";
try{h=new URL(r).hostname}catch(e){}
function m(x,utm){
x=String(x||"").replace(/^\\s+|\\s+$/g,"").toLowerCase().replace(/^www\\./,"");
if(!x)return"";
for(var i=0;i<S.length;i++){
var e=S[i];
if(utm?e.u===0:e.p&&r.indexOf(e.p)===-1)continue;
if(e.a.indexOf(x)!==-1)return e.k;
for(var j=0;j<e.h.length;j++){var d=e.h[j];if(x===d||x.slice(-d.length-1)==="."+d)return e.k}
}
return"";
}
var pf=m(h,false);
if(!pf){try{pf=m(new URLSearchParams(location.search).get("utm_source"),true)}catch(e){}}
var c=document.currentScript,cv=!!c&&c.getAttribute("data-c")==="1",sy=cv&&c.getAttribute("data-s")==="1";
if(!pf&&!cv)return;
window.__at=1;
var k=c.getAttribute("data-t"),o=c.src.replace(/\\/t\\.js(\\?.*)?$/,"");
var u=location.href,st=0,x=o+"/track/"+k;
try{var n=performance.getEntriesByType("navigation")[0];st=n&&n.responseStatus||0}catch(e){}
function post(d){
if(tm)d.test=1;
var b=JSON.stringify(d);
if(navigator.sendBeacon)navigator.sendBeacon(x,new Blob([b],{type:"text/plain;charset=UTF-8"}));
else fetch(x,{method:"POST",body:b,headers:{"Content-Type":"text/plain;charset=UTF-8"},keepalive:!0}).catch(function(){});
}
function nfOf(ti){
if(!st)return /(^|[^0-9])404([^0-9]|$)|not found/i.test(ti)?1:0;
return st>199&&st<300&&/(^|[|:\\u00b7\\u2022\\u2013\\u2014-]\\s*)(404 page not found|404 not found|404 error|error 404|page not found|not found|404)\\s*([|:\\u00b7\\u2022\\u2013\\u2014-]|$)/i.test(ti)?1:0;
}
var T="ansvisor_t",tv=null,tm=!1;
if(cv){try{tv=JSON.parse(sessionStorage.getItem(T)||"null");if(!tv||!tv.id||!tv.f)tv=null}catch(e){}tm=!!tv||/[?&]ansvisor_test=1(&|$)/.test(location.search)}
if(pf&&!tm){
var nf=nfOf(document.title||"");
post({u:u,r:r,s:pf,v:V,a:navigator.userAgent,t:Date.now(),l:navigator.language,d:screen.width+"x"+screen.height,st:st,nf:nf});
if(!nf&&(!st||st>199&&st<300)){
var again=function(){setTimeout(function(){if(nfOf(document.title||""))post({k:"nf",u:u,s:pf,a:navigator.userAgent,st:st})},1500)};
if(document.readyState==="complete")again();else window.addEventListener("load",again);
}
}
if(!cv)return;
var G=${JSON.stringify(CONVERSION_GOALS)},K="ansvisor_v",W=2592e6,now=Date.now();
var ok=!1,q=[],v=null,old=!1,last="";
function here(){return location.origin+location.pathname}
function rid(){
var a="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_",s="",rb=null;
try{rb=crypto.getRandomValues(new Uint8Array(22))}catch(e){}
for(var i=0;i<22;i++)s+=a.charAt((rb?rb[i]:Math.floor(Math.random()*256))&63);
return s;
}
try{var j=JSON.parse(localStorage.getItem(K)||"null");if(j&&j.id&&j.f&&now-j.f.at<W){v=j;old=!0}else if(j)localStorage.removeItem(K)}catch(e){}
if(!v&&pf)v={id:rid(),f:{s:pf,u:here(),at:now}};
function keep(){if(v)try{localStorage.setItem(K,JSON.stringify(v))}catch(e){}}
function send(d){if(!v)return;d.id=v.id;d.f=v.f;d.u=d.u||here();if(ok)post(d);else q.push(d)}
function grant(){ok=!0;keep();var w=q;q=[];for(var i=0;i<w.length;i++)post(w[i])}
function deny(){ok=!1;q=[];try{localStorage.removeItem(K)}catch(e){}}
function pv(){var p=here();if(p===last)return;last=p;send({k:"pv"})}
var SA=${JSON.stringify(SURVEY_ANSWERS)},SK="ansvisor_s",SQ="ansvisor_sq",se=null,asked=!1,shown=!1;
function sm(){try{if(se)sessionStorage.setItem(SQ,JSON.stringify(se));else sessionStorage.removeItem(SQ)}catch(e){}}
function sv(d){
var t=Date.now();
if(se&&!shown&&!(t-se.at<6e5))se=null;
if(!se){try{if(t-(+localStorage.getItem(SK)||0)<${SURVEY_QUIET_DAYS * 864e5})return}catch(e){return}se={at:t}}
se.g=d.g;se.o=d.o;se.val=d.val;se.cur=d.cur;se.u=d.u||here();
sm();ask();
}
function ask(){
if(!se||asked)return;
var t=Date.now();
if(!(t-se.at<6e5)||se.sh&&t-se.sh>5e3){se=null;return sm()}
asked=!0;
var L=String(document.documentElement&&document.documentElement.lang||"").slice(0,2).toLowerCase();
try{fetch(x,{method:"POST",body:JSON.stringify({k:"sq",u:location.origin,l:L}),headers:{"Content-Type":"text/plain;charset=UTF-8"}}).then(function(r){return r.status===200&&r.json()}).then(function(j){if(j&&j.survey&&j.copy)card(j.copy,L==="ar");else{se=null;sm()}}).catch(function(){})}catch(e){}
}
function el(t,css,tx){var n=document.createElement(t);n.style.cssText=css;if(tx)n.appendChild(document.createTextNode(tx));if(t==="button")n.setAttribute("type","button");return n}
function card(C,R){
var b=document.body;
if(shown||!se||!b)return;
shown=!0;se.sh=Date.now();sm();
try{localStorage.setItem(SK,String(se.sh))}catch(e){}
var side=R?"left":"right",
N=["ChatGPT","Gemini","Perplexity","Copilot","Google",C[1],C[2],C[3]],O=[0,1,2,3,4,5,6],i,j,s,
F="margin:0;font-family:inherit;text-transform:none;letter-spacing:normal;box-shadow:none;cursor:pointer;",
bx=el("div","position:fixed;bottom:16px;"+side+":16px;z-index:2147483647;box-sizing:border-box;width:290px;max-width:calc(100vw - 32px);padding:14px;background:#fff;color:#111;border-radius:12px;box-shadow:0 0 0 1px rgba(0,0,0,.08),0 10px 28px rgba(0,0,0,.14);font:13px/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;text-align:start"),
X=el("button",F+"position:absolute;top:8px;"+side+":10px;padding:2px 6px;border:0;background:none;color:#777;font-size:18px;line-height:1","\\u00d7"),
op=el("div","display:flex;flex-wrap:wrap;gap:6px"),
sk=el("button",F+"margin-top:9px;padding:0;border:0;background:none;color:#666;font-size:12px;text-decoration:underline",C[4]);
function done(){document.removeEventListener("keydown",esc);if(bx.parentNode)bx.parentNode.removeChild(bx);se=null;sm()}
function esc(e){if(e.key==="Escape"||e.key==="Esc")done()}
function pick(a){post({k:"sv",id:ok&&v?v.id:rid(),u:se.u,a:a,s:v?v.f.s:void 0,g:se.g,o:se.o,val:se.val,cur:se.cur});done()}
function opt(k){var n=el("button",F+"padding:4px 9px;border:1px solid #d8d4cc;border-radius:99px;background:#fff;color:#111;font-size:12px;line-height:1.3",N[k]);n.onclick=function(){pick(SA[k])};return n}
for(i=6;i>0;i--){j=Math.floor(Math.random()*(i+1));s=O[i];O[i]=O[j];O[j]=s}
O.push(7);
for(i=0;i<O.length;i++)op.appendChild(opt(O[i]));
bx.setAttribute("role","region");bx.setAttribute("aria-label",C[0]);bx.setAttribute("aria-live","polite");
if(R)bx.setAttribute("dir","rtl");
X.setAttribute("aria-label",C[5]);X.onclick=done;sk.onclick=done;
bx.appendChild(X);
bx.appendChild(el("p","margin:0 0 8px;padding-"+side+":24px;color:#111;font-size:14px;font-weight:600;line-height:1.3",C[0]));
bx.appendChild(op);bx.appendChild(sk);b.appendChild(bx);
document.addEventListener("keydown",esc);
}
function gc(it){return it&&it[0]==="consent"&&it[2]&&it[2].analytics_storage?it:null}
if(tm){
v=tv||{id:"ansvisor-test-"+now.toString(36),f:{s:"test",u:here(),at:now}};old=!!tv;
var dn=deny;
keep=function(){try{sessionStorage.setItem(T,JSON.stringify(v))}catch(e){}};
deny=function(){dn();try{sessionStorage.removeItem(T)}catch(e){}};
}
var dl=window.dataLayer||[],up="",df="",rg=!1;
for(var i=0;i<dl.length;i++){var it=gc(dl[i]);if(!it)continue;if(it[1]==="update")up=it[2].analytics_storage;else if(it[2].region)rg=!0;else df=it[2].analytics_storage}
if(up==="denied")deny();
else if(up==="granted")ok=!0;
else if(df==="denied")ok=!1;
else if(rg)ok=old;
else ok=df==="granted"||old||c.getAttribute("data-consent")==="always";
function num(x,max,whole){if(typeof x==="string"&&x!=="")x=+x;return typeof x==="number"&&isFinite(x)&&x>=0&&x<=max&&(!whole||x%1===0)?x:void 0}
function cmd(t,a){
if(t==="consent"){if(a==="granted")grant();else if(a==="denied")deny();return}
if(t!=="conversion")return;
if(typeof a==="string")a={type:a};
a=a||{};
var g=String(a.type||a.goal||"custom"),known=G.indexOf(g)!==-1,d={k:"cv",g:known?g:"custom",o:"call"},x;
if(a.label||!known)d.n=String(a.label||g).slice(0,80);
x=num(a.value,1e9);if(x!==void 0)d.val=x;
if(a.currency)d.cur=String(a.currency).slice(0,10);
x=num(a.units,1e5,!0);if(x!==void 0)d.q=x;
if(a.order!=null)d.ref=String(a.order).slice(0,200);
send(d);if(sy)sv(d);
}
var Q=window.ansvisor&&window.ansvisor.q||[];
window.ansvisor=function(t,a){cmd(t,a)};
if(sy){try{se=JSON.parse(sessionStorage.getItem(SQ)||"null")}catch(e){}ask()}
for(var i=0;i<Q.length;i++)if(Q[i][0]==="consent")cmd(Q[i][0],Q[i][1]);
for(var i=0;i<Q.length;i++)if(Q[i][0]!=="consent")cmd(Q[i][0],Q[i][1]);
function fm(e){
var f=e.target;
if(!v&&!sy||!f||f.tagName!=="FORM"||f.__av||f.getAttribute("data-ansvisor")==="off")return;
var g=f.getAttribute("data-ansvisor-goal");
if(!g){
if(!f.querySelector("input[type=email],input[name*=email]"))return;
if(f.querySelector("input[type=password]")&&!f.querySelector("input[autocomplete=new-password]"))return;
g="signup";
}
f.__av=1;
var d={k:"cv",g:G.indexOf(g)!==-1?g:"custom",o:"form"},n=f.getAttribute("data-ansvisor-label")||f.getAttribute("id")||f.getAttribute("name");
if(n)d.n=String(n).slice(0,80);
send(d);if(sy)sv(d);
}
var seen={};
function ga(it){
var n,p,o=null,d,x;
if(!it||typeof it!=="object")return;
if(it[0]==="event"){n=it[1];p=it[2]}else{n=it.event;p=it.ecommerce;o=it}
if(n!=="purchase"&&n!=="generate_lead")return;
if(!p||typeof p!=="object")p={};
function f(k){return p[k]!=null?p[k]:o&&o[k]!=null?o[k]:void 0}
d={k:"cv",g:"signup",o:"analytics"};
if(n==="purchase"){
x=f("transaction_id");
if(x==null||x==="")return;
x=String(x).slice(0,200);
if(seen["p:"+x])return;
seen["p:"+x]=1;d.g="order";d.ref=x;
}else{if(seen.l===here())return;seen.l=here()}
x=num(f("value"),1e9);if(x!==void 0)d.val=x;
x=f("currency");if(x&&d.val!==void 0)d.cur=String(x).slice(0,10);
send(d);
}
function fr(w){try{var a=document.getElementsByTagName("iframe");for(var i=0;i<a.length;i++)if(a[i].contentWindow===w)return a[i]}catch(e){}return null}
function em(n,g,el){
var a,b;
if(seen[n]===here())return;
for(;el&&el.getAttribute;el=el.parentNode){
if(el.getAttribute("data-ansvisor")==="off")return;
a=a||el.getAttribute("data-ansvisor-goal");
b=b||el.getAttribute("data-ansvisor-label");
}
seen[n]=here();g=a||g;
send({k:"cv",g:G.indexOf(g)!==-1?g:"custom",o:"embed",n:String(b||n).slice(0,80)});
}
if(!v){if(sy)document.addEventListener("submit",fm,!0);return}
window.dataLayer=dl;
if(ok)keep();
if(old)pv();else last=here();
var dp=dl.push;
dl.push=function(){
try{for(var i=0;i<arguments.length;i++){var it=gc(arguments[i]);if(!it)continue;var s=it[2].analytics_storage;
if(it[1]==="update"){if(s==="granted")grant();else deny()}else if(s==="denied")ok=!1}}catch(e){}
for(var i=0;i<arguments.length;i++)try{ga(arguments[i])}catch(e){}
return dp.apply(dl,arguments);
};
for(var i=0;i<dl.length;i++)try{ga(dl[i])}catch(e){}
document.addEventListener("submit",fm,!0);
window.addEventListener("message",function(e){try{
var m=e.data,s=String(e.origin||"");
if(!m||typeof m!=="object")return;
if(m.type==="form-submit"&&/^https:\\/\\/([a-z0-9-]+\\.)*typeform\\.com$/.test(s))em("Typeform","signup",fr(e.source));
else if(m.event==="calendly.event_scheduled"&&s==="https://calendly.com")em("Calendly","demo",fr(e.source));
else if(m.type==="hsFormCallback"&&m.eventName==="onFormSubmitted"&&(s===location.origin||/^https:\\/\\/([a-z0-9-]+\\.)*(hsforms|hubspot)\\.(com|net)$/.test(s)))em("HubSpot","signup",fr(e.source));
}catch(x){}});
window.addEventListener("hs-form-event:on-submission:success",function(){try{em("HubSpot","signup",null)}catch(x){}});
var hp=window.history&&history.pushState;
if(hp)history.pushState=function(){var res=hp.apply(history,arguments);try{pv()}catch(e){}return res};
window.addEventListener("popstate",function(){try{pv()}catch(e){}});
})();
`;
}
