// Standalone so the cover can paint before the game UI loads.
export const BOOT_STYLES = `
.cc-boot{--p:0;position:absolute;inset:0;z-index:30000;isolation:isolate;overflow:hidden;background:#202e55;color:#fff2d9;text-align:center;font:600 clamp(14px,2.35vmin,22px) KottarBaloo,system-ui,sans-serif;text-shadow:0 2px 6px #10183b}
.cc-boot *{margin:0;box-sizing:border-box}
.cc-boot-view,.cc-boot:before{position:absolute;inset:-3%;z-index:-2;background:var(--village) 54% center/cover no-repeat;filter:blur(clamp(3px,.65vmin,9px))}
.cc-boot:before{content:"";z-index:-1;background:radial-gradient(ellipse at 50% 44%,#15255075,transparent 66%),linear-gradient(#1d24432e,transparent 34%,#171c4366 80%,#13163588);filter:none}
.cc-boot-snow,.cc-boot-snow span{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.cc-boot-snow span{animation:ccFlurry 11s ease-in-out infinite alternate}
.cc-boot-snow span:nth-child(2){animation-duration:7s;animation-delay:-5s}
.cc-boot-snow span:last-child{animation-duration:5s;animation-delay:-2s;filter:none}
.cc-boot-snow i{position:absolute;top:-8px;aspect-ratio:1;border-radius:50%;background:radial-gradient(#fff 12%,#f6fcffd9 34%,#eef7ff00 72%);animation:ccSnow linear infinite}
@keyframes ccSnow{0%{transform:translate(0,0)}32%{transform:translate(calc(var(--drift)*.32 + 1vw),33vh)}66%{transform:translate(calc(var(--drift)*.66 - .7vw),68vh)}100%{transform:translate(var(--drift),104vh)}}
@keyframes ccFlurry{0%,12%{opacity:.24}65%,100%{opacity:.92}}
@media(prefers-reduced-motion:reduce){.cc-boot-snow{display:none}}
.cc-boot-brand{position:absolute;top:44%;left:50%;transform:translate(-50%,-50%);width:min(64vw,67vh,820px);aspect-ratio:3/2;background:var(--wordmark) center/contain no-repeat;filter:drop-shadow(0 5px 12px #19214385);font-size:clamp(22px,7vmin,58px)}
.cc-boot-brand[data-art]{color:transparent;text-shadow:none}
.cc-boot-line{position:absolute;top:80%;width:min(72vw,110vh,1060px);height:clamp(4px,.78vh,9px);left:50%;transform:translateX(-50%);border-radius:50px;background:#141e4191;box-shadow:0 0 0 1px #fff2cf80,0 2px 7px #10183866}
.cc-boot-fill{position:relative;width:100%;height:100%;transform:translateX(calc((var(--p) - 1) * 100%));transition:transform .85s cubic-bezier(.25,.4,.33,1);border-radius:inherit}
.cc-boot-line:before{content:"";position:absolute;inset:0;transform-origin:left;transform:scaleX(var(--p));transition:transform .85s cubic-bezier(.25,.4,.33,1);border-radius:inherit;background:linear-gradient(90deg,#ffa23a,#ffda60 65%,#fffce0);box-shadow:0 0 6px #ffcc43,0 0 17px #ff9929}
.cc-boot-line:after{content:"";position:absolute;inset:25% 0;background:#fff6ca;border-radius:inherit;transform-origin:left;transform:scaleX(var(--p));transition:transform .85s cubic-bezier(.25,.4,.33,1)}
.cc-boot-star{position:absolute;right:0;top:50%;transform:translate(50%,-50%);width:clamp(14px,3.35vmin,34px);aspect-ratio:1;filter:drop-shadow(0 0 1.5px #ffbc21) drop-shadow(0 0 4px #ffb322bb)}
.cc-boot-star:before,.cc-boot-star:after{content:"";position:absolute;inset:0;background:radial-gradient(#fff 6%,#fff4a4 39%,#ffc02a 68%);clip-path:polygon(50% 1%,64% 33%,100% 37%,73% 61%,81% 98%,50% 78%,19% 98%,27% 61%,0 37%,36% 33%)}
.cc-boot-star:after{inset:-36%;background:radial-gradient(closest-side,#fffde8aa,#ffb52666 36%,transparent);clip-path:none;animation:boot-light 1.4s ease-in-out infinite alternate}
@keyframes boot-light{to{opacity:.55;transform:scale(.66)}}
/* Local joints on the 216 x 288 Britta sprite cells. */
.cc-boot-run{--stride:.64s;position:absolute;bottom:0;right:0;width:min(12vw,9.4vh,92px);aspect-ratio:3/4;transform:translate(27%,-5%);filter:drop-shadow(0 1px 1px #16163766)}
.cc-boot-run i{display:block;position:absolute;inset:0}
.cc-boot-run .stride-body{animation:stride-lift calc(var(--stride) / 2) ease-in-out infinite}
.cc-boot-run .cut{background:var(--runner) 0 0/400% 100% no-repeat}
.cc-boot-run .coat{clip-path:polygon(39% 41%,62% 39%,70% 46%,68% 59%,74% 67%,65% 72%,55% 75%,43% 74%,26% 68%,29% 60%,35% 53%)}
.cc-boot-run .head{clip-path:polygon(18% 0,87% 0,87% 42%,75% 44%,69% 45%,70% 50%,52% 45%,36% 45%,36% 29%,18% 26%);transform-origin:54% 43%;animation:stride-nod calc(var(--stride) / 2) ease-in-out infinite}
.cc-boot-run .braid{clip-path:polygon(8% 28%,31% 28%,34% 36%,51% 36%,50% 43%,34% 46%,8% 46%);transform-origin:46% 39%;animation:stride-braid calc(var(--stride) / 2) ease-in-out infinite}
.cc-boot-run .arm{clip-path:polygon(19% 48%,36% 45.8%,51% 46%,55% 49%,51% 52%,39% 55%,30% 59%,20% 58%);transform-origin:50% 49.5%;animation:stride-arm var(--stride) ease-in-out infinite}
.cc-boot-run .leg{transform-origin:50% 70%;animation:stride-thigh var(--stride) linear infinite}
.cc-boot-run .thigh,.cc-boot-run .boot{background-position:33.33333% 0}
.cc-boot-run .thigh{clip-path:polygon(42% 71%,57% 71%,56% 81%,42% 81%)}
.cc-boot-run .boot{clip-path:polygon(41% 76%,57% 76%,62% 96%,38% 96%);transform-origin:49% 78%;animation:stride-knee var(--stride) linear infinite}
.cc-boot-run .far,.cc-boot-run .far .boot{animation-delay:calc(var(--stride) / -2)}
.cc-boot-run .far{filter:brightness(.82)}
@keyframes stride-lift{0%,100%{transform:translateY(-5%)}50%{transform:translateY(1%)}}
@keyframes stride-nod{0%,100%{transform:rotate(-2deg)}50%{transform:rotate(2deg)}}
@keyframes stride-braid{0%,100%{transform:rotate(-11deg)}50%{transform:rotate(13deg)}}
@keyframes stride-arm{0%,100%{transform:rotate(3deg)}50%{transform:rotate(-161deg)}}
@keyframes stride-thigh{
  0%,100%{transform:rotate(-53deg)}12.5%{transform:rotate(-31deg)}25%{transform:rotate(-9deg)}
  37.5%{transform:rotate(20deg)}50%{transform:rotate(35deg)}62.5%{transform:rotate(18deg)}
  75%{transform:rotate(-26deg)}87.5%{transform:rotate(-59deg)}
}
@keyframes stride-knee{
  0%,100%{transform:rotate(10deg)}12.5%{transform:rotate(3deg)}25%{transform:rotate(14deg)}
  37.5%{transform:rotate(18deg)}50%{transform:rotate(36deg)}62.5%{transform:rotate(68deg)}
  75%{transform:rotate(86deg)}87.5%{transform:rotate(53deg)}
}
.cc-boot[data-state=revealing] .cc-boot-run i{animation-play-state:paused}
@media(prefers-reduced-motion:reduce){.cc-boot-run i{animation:none}.cc-boot-run .arm:not(.far){transform:rotate(-108deg)}.cc-boot-run .leg.far{transform:rotate(23deg)}}
.cc-boot-tail{position:absolute;top:84%;bottom:0;width:100%;overflow:auto;padding:3px 6%}
.cc-boot-hint{margin-top:5px;font-size:.86em}
.cc-boot-reload{display:none;margin:12px auto;background:#a42635;color:ivory;border:2px solid #f7cb89;padding:12px 26px;border-radius:30px;cursor:pointer}
.cc-boot[data-state=failed] .cc-boot-reload{display:block}
.cc-boot[data-state=failed] .cc-boot-tail{top:62%;background:#15193999;padding-top:14px}
.cc-boot[data-state=failed] .cc-boot-line{display:none}
.cc-boot[data-state=revealing]{animation:cc-boot-out .68s ease both;pointer-events:none}
.cc-boot[data-complete] :is(.cc-boot-fill,.cc-boot-line):before,.cc-boot[data-complete] .cc-boot-line:after,.cc-boot[data-complete] .cc-boot-fill{transition-duration:.28s}
.cc-boot[data-state=revealing] .cc-boot-run{animation-play-state:paused}
@keyframes cc-boot-out{to{opacity:0}}
@media(orientation:portrait){.cc-boot-brand{width:min(86vw,62vh);top:45%}.cc-boot-line{top:72%;width:78vw}.cc-boot-tail{top:76%}.cc-boot-view{background-position:70% center}}
@media(prefers-reduced-motion:reduce){.cc-boot-run,.cc-boot-star:after{animation:none}.cc-boot-line:before,.cc-boot-line:after,.cc-boot-fill{transition:none}}
.cc-boot-brand[data-art] .cc-boot-glow{position:absolute;inset:0;pointer-events:none;filter:drop-shadow(0 0 4px #ffcd39) drop-shadow(0 0 10px #ffae2477);animation:boot-breath 4s ease-in-out infinite}
.cc-boot-glow:before{content:"";position:absolute;inset:0;mask:var(--wordmark) center/contain no-repeat;clip-path:ellipse(2% 3% at 47.7% 42%);background:#acffff}
@keyframes boot-breath{0%,100%{opacity:.38}50%{opacity:.94}}
.cc-boot[data-state=flying] .cc-boot-brand,.cc-boot[data-flight] .cc-boot-brand{top:50%;will-change:transform}
.cc-boot[data-flight] :is(.cc-boot-line,.cc-boot-tail){opacity:0;transition:opacity .22s ease}
@media(prefers-reduced-motion:reduce){.cc-boot-brand[data-art] .cc-boot-glow{animation:none;opacity:.72}}
`;


