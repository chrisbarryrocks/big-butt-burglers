'use strict';
// This file also ships as build.cjs with an exported game. No downloads or npm install.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const introSource=()=>"(()=>{\nfunction displayFilter(settings){\n  const {width,height,display,displayRules:rules}=settings;\n  let colors,quant,tiles,levels;\n  if(rules?.channelBits&&rules.channelBits<8){\n    const peak=(1<<rules.channelBits)-1;\n    levels=Uint8Array.from({length:256},(_,i)=>Math.round(Math.round(i*peak/255)*255/peak));\n  }\n  if (settings.fixed) {\n    colors = settings.fixed.map(hex => [1,3,5].map(k => parseInt(hex.slice(k,k+2),16)));\n    quant = new Int16Array(32768).fill(-1);\n    const cells=rules?.cells||(['NES','Game Boy Color'].includes(display)?{w:8,h:8,max:4}:null);\n    if(cells)tiles={cells,\n      indices:new Uint8Array(width*height),counts:new Uint8Array(colors.length),nearest:new Uint8Array(colors.length),\n      distances:colors.map(a=>colors.map(b=>a.reduce((d,c,i)=>d+(c-b[i])**2,0)))\n    };\n  }\n  function reduceTiles(pixels){\n    const {counts,indices,nearest,distances,cells}=tiles;\n    // Quantize less-used shades to the surviving colors in this row or tile.\n    for(let y=0;y<height;y+=cells.h)for(let x=0;x<width;x+=cells.w){\n      counts.fill(0);\n      let used=0;\n      for(let row=y;row<Math.min(y+cells.h,height);++row)\n        for(let col=x;col<Math.min(x+cells.w,width);++col)if(counts[indices[row*width+col]]++===0)used++;\n      if(used<=cells.max)continue;\n      const keep=[];\n      for(let k=0;k<cells.max;k++){\n        let best=0;\n        for(let i=1;i<counts.length;i++)if(counts[i]>counts[best])best=i;\n        keep.push(best);counts[best]=0;\n      }\n      for(let i=0;i<counts.length;i++){\n        nearest[i]=counts[i]?keep.reduce((a,b)=>distances[i][a]<=distances[i][b]?a:b):i;\n      }\n      for(let row=y;row<Math.min(y+cells.h,height);++row)for(let col=x;col<Math.min(x+cells.w,width);++col){\n        const offset=row*width+col,rgb=colors[nearest[indices[offset]]];\n        pixels[offset*4]=rgb[0];pixels[offset*4+1]=rgb[1];pixels[offset*4+2]=rgb[2];\n      }\n    }\n  }\n  return function mapColors(output) {\n    if (!quant&&!levels) return;\n    const pixels = output.getImageData(0, 0, width, height);\n    const u = pixels.data;\n    if(levels){\n      for(let i=0;i<u.length;i+=4){u[i]=levels[u[i]];u[i+1]=levels[u[i+1]];u[i+2]=levels[u[i+2]];}\n      output.putImageData(pixels,0,0);\n      return;\n    }\n    for (let i = 0; i < u.length; i += 4) {\n      const r = u[i], green = u[i+1], b = u[i+2];\n      const key = ((r>>3)<<10)|((green>>3)<<5)|(b>>3);\n      let j = quant[key];\n      if (j === -1) {\n        let best = Infinity;\n        for (let k = 0; k < colors.length; k++) {\n          const p = colors[k], d = (p[0]-r)**2 + (p[1]-green)**2 + (p[2]-b)**2;\n          if (d < best) { best = d; j = k; }\n        }\n        quant[key] = j;\n      }\n      const rgb = colors[j];\n      if(tiles)tiles.indices[i>>2]=j;\n      u[i] = rgb[0]; u[i+1] = rgb[1]; u[i+2] = rgb[2]; u[i+3] = 255;\n    }\n    if(tiles)reduceTiles(u);\n    output.putImageData(pixels, 0, 0);\n  };\n}\nfunction drawTitleArt(c,W,H,settings,colors){\n  const {bg,ink,accent,trim,theme}=colors\n  const seedText=[settings.genre,settings.topic,settings.title].join('|')\n  let seed=Number(settings.seed)>>>0\n  for(const ch of seedText)seed=Math.imul(seed^ch.codePointAt(0),16777619)>>>0\n  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)\n  const rand=(a,b)=>a+random()*(b-a)\n  const words=(seedText+' '+(settings.objective||'')+' '+(settings.firstMove||'')).toLowerCase()\n  const is=re=>re.test(words)\n  const small=settings.displayRules?.scaling!=='smooth'&&W<=512\n  const fixed=settings.fixed||settings.displayRules?.palette\n  const rgb=v=>[1,3,5].map(i=>parseInt(v.slice(i,i+2),16))\n  const luminance=v=>{const [r,g,b]=rgb(v);return r*.22+g*.7+b*.08}\n  const swatches=Array.from(new Set([...theme,bg,ink,accent,trim])).sort((a,b)=>luminance(a)-luminance(b))\n  const dark=swatches[0],light=swatches.at(-1),few=!!fixed&&swatches.length<=4\n  const hue=(i,other)=>theme[i]&&![dark,light].includes(theme[i])?theme[i]:other\n  const ocean=hue(2,swatches.at(-2)||accent),orange=hue(3,swatches[1]||trim)\n  const gold=hue(4,light),violet=hue(5,orange)\n  const bits=settings.displayRules?.channelBits||8,levels=(1<<bits)-1\n  function mix(a,b,t){\n    const A=rgb(a),B=rgb(b),values=A.map((v,i)=>Math.round(v+(B[i]-v)*t))\n    if(fixed?.length){\n      let nearest=a,best=Infinity\n      for(const candidate of swatches){\n        const d=rgb(candidate).reduce((n,v,i)=>n+(v-values[i])**2,0)\n        if(d<best){nearest=candidate;best=d}\n      }\n      return nearest\n    }\n    return '#'+values.map(v=>Math.round(Math.round(v*levels/255)*255/levels).toString(16).padStart(2,'0')).join('')\n  }\n  // Work in a 100-unit-tall panorama. Round every edge independently on\n  // the destination pixel grid so neighboring tiles always meet.\n  const top=Math.ceil(H*.317),bottom=Math.floor(H*.754),height=bottom-top\n  const k=height/100,w=W/k,mid=w/2\n  const step=small?1:Math.max(1,Math.round(H/(settings.format==='3d'?420:315)))\n  const scale=k/step,S=v=>Math.round(v*scale)*step\n  const rect=(x,y,a,b,col)=>{\n    const L=S(x),T=S(y)\n    c.fillStyle=col;c.fillRect(L,T,Math.max(step,S(x+a)-L),Math.max(step,S(y+b)-T))\n  }\n  function oval(x,y,rx,ry,col){\n    if(rx<=0||ry<=0)return\n    const r=Math.max(1,Math.round(ry*scale)),cy=S(y)\n    c.fillStyle=col\n    for(let j=-r;j<=r;j++){\n      const d=rx*Math.sqrt(1-j*j/((r+.5)*(r+.5)))\n      c.fillRect(S(x-d),cy+j*step,Math.max(step,S(x+d)-S(x-d)),step)\n    }\n  }\n  function poly(col,...p){\n    let lo=Infinity,hi=-Infinity\n    for(let i=1;i<p.length;i+=2){lo=Math.min(lo,p[i]);hi=Math.max(hi,p[i])}\n    c.fillStyle=col\n    for(let j=Math.round(lo*scale);j<Math.round(hi*scale);j++){\n      const y=(j+.5)/scale,cuts=[]\n      for(let i=0,n=p.length-2;i<p.length;n=i,i+=2){\n        if((p[i+1]>y)!==(p[n+1]>y))cuts.push(p[i]+(p[n]-p[i])*(y-p[i+1])/(p[n+1]-p[i+1]))\n      }\n      cuts.sort((a,b)=>a-b)\n      for(let i=1;i<cuts.length;i+=2)c.fillRect(S(cuts[i-1]),j*step,Math.max(step,S(cuts[i])-S(cuts[i-1])),step)\n    }\n  }\n  function line(x,y,X,Y,col,size=1){\n    const n=Math.max(1,Math.ceil(Math.max(Math.abs(x-X),Math.abs(y-Y))*scale))\n    for(let i=0;i<=n;i++)rect(x+(X-x)*i/n,y+(Y-y)*i/n,size,size,col)\n  }\n  function sparkle(x,y,r,col=light){\n    rect(x-r,y,2*r+1,1,col);rect(x,y-r,1,2*r+1,col)\n    if(r>=4)rect(x-1,y-1,3,3,col)\n  }\n  function sprite(name,x,feet,size){\n    const rows=settings.sprites?.[name]\n    if(!Array.isArray(rows)||!rows.length||typeof rows[0]!=='string'||!rows[0].length)return\n    const factor=size*scale/Math.max(rows.length,rows[0].length)\n    const pw=Math.max(step,Math.round(factor)*step)\n    // A custom 64px sprite may be taller than a whole handheld scene.\n    const nx=Math.max(1,Math.round(rows[0].length*Math.min(factor,1)))\n    const ny=Math.max(1,Math.round(rows.length*Math.min(factor,1)))\n    const X=S(x)-Math.floor(nx*pw/2),Y=S(feet)-ny*pw\n    const border=Math.max(step,Math.round(pw*.32/step)*step)\n    for(const edge of [border,0]){\n      for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){\n        const row=rows[Math.floor((j+.5)*rows.length/ny)]\n        const v=theme[row[Math.floor((i+.5)*row.length/nx)]]\n        if(!v)continue\n        c.fillStyle=edge?dark:v\n        c.fillRect(X+pw*i-edge,Y+pw*j-edge,pw+2*edge,pw+2*edge)\n      }\n    }\n  }\n  const sunset=random()>.55\n  const land=few?swatches[1]:mix(dark,ocean,.58)\n  const distant=few?swatches.at(-2):mix(violet,ocean,.46)\n  const haze=few?light:mix(light,gold,.46)\n  const skybase=few?bg:mix(bg,sunset?violet:ocean,.16)\n  const skyend=few?bg:mix(sunset?orange:ocean,gold,.36)\n  const sunX=w*rand(.18,.33),sunY=rand(25,37),sunR=rand(13,20)\n  c.save()\n  c.globalAlpha=1;c.imageSmoothingEnabled=false\n  c.fillStyle=bg;c.fillRect(0,0,W,H)\n  c.beginPath();c.rect(0,top,W,height);c.clip();c.translate(0,top)\n  if(random()<.5){c.translate(W,0);c.scale(-1,1)}\n  function sky(moon=false){\n    if(!few){\n      const bands=small?10:24\n      for(let i=0;i<bands;i++){\n        const t=i/(bands-1)\n        rect(0,i*64/bands,w,64/bands+1,mix(skybase,moon?land:skyend,t*t))\n      }\n    }\n    rect(0,63,w,39,moon?land:skyend)\n    if(!fixed)for(const r of [1.55,1.32,1.15])oval(sunX,sunY,sunR*r,sunR*r,mix(moon?land:skyend,moon?ocean:gold,1.65-r))\n    oval(sunX,sunY,sunR,sunR,moon?light:haze)\n    if(moon)oval(sunX+sunR*.35,sunY-sunR*.2,sunR*.88,sunR*.88,skybase)\n    if(moon||few)for(let i=0;i<w/9;i++){\n      const x=rand(2,w-2),y=rand(4,42)\n      if(Math.abs(x-sunX)>sunR+3)sparkle(x,y,i%8===0?2:0,i%3?distant:light)\n    }\n    for(let i=0;i<w/66;i++){\n      const x=rand(0,w),y=rand(13,46),r=rand(6,15)\n      const col=few?distant:mix(moon?land:skyend,light,rand(.12,.43))\n      rect(x-r*1.8,y,3.6*r,2,col);rect(x-r,y-2,2*r,2,col);rect(x-r*.4,y-4,.8*r,3,col)\n      rect(x+r*1.9,y,5,1,col)\n    }\n  }\n  function mountains(y,amplitude,col,peaks=false){\n    let x=-15\n    while(x<w){\n      const span=rand(28,57),h=rand(.48,1)*amplitude,tip=x+span*rand(.39,.73)\n      poly(col,x-21,y+2,tip,y-h,x+span+16,y+2)\n      if(peaks){\n        poly(land,tip,y-h,x+span+16,y+2,tip+4,y+2,tip+8,y-h*.53)\n        poly(haze,tip,y-h,tip+10,y-h*.73,tip+4,y-h*.78,tip+1,y-h*.70,tip-3,y-h*.83,tip-10,y-h*.72)\n      }\n      x+=span*.81\n    }\n    rect(0,y,w,101-y,col)\n  }\n  function pine(x,y,r,col){\n    rect(x-r*.06,y-r*.48,r*.12,r*.5,col)\n    for(let i=0;i<3;i++){\n      const half=r*(.165+.045*i),t=y-r+i*r*.21\n      poly(col,x,t,x+half,t+r*.43,x-half,t+r*.43)\n    }\n  }\n  function grass(x,y,a,b,col,n){\n    for(let i=0;i<n;i++){\n      const X=x+rand(0,a),Y=y+rand(0,b)\n      rect(X,Y,rand(1,5),1,col);if(i%4===0)rect(X+1,Y-2,1,2,col)\n    }\n  }\n  function sea(y){\n    const base=few?ocean:mix(dark,ocean,.68)\n    rect(0,y,w,100-y,base)\n    rect(0,y,w,2,haze)\n    for(let i=0;i<w*.6;i++){\n      const X=rand(0,w),Y=rand(y+2,100)\n      rect(X,Y,rand(1,11),1,Math.abs(X-sunX)<rand(7,26)?gold:i%3?land:ocean)\n    }\n  }\n  function headland(holder){\n    poly(dark,-2,74,w*.15,70,w*.21,74,w*.33,79,w*.41,85,w*.37,91,w*.47,100,-2,102)\n    poly(land,-2,72,w*.14,68,w*.22,72,w*.33,77,w*.41,83,w*.28,83,w*.2,79,-2,80)\n    for(let x=0;x<w*.36;x+=3)rect(x,71+Math.max(0,(x-w*.16)*.14)-random()*3,2,5,land)\n    pine(9,81,42,dark);pine(25,83,27,dark)\n    if(holder)sprite('player',w*.285,80,31)\n  }\n  function flags(x,y,n=1){\n    rect(x,y,1,10,dark)\n    poly(orange,x+1,y,x+11*n,y+2,x+1,y+5)\n  }\n  function skyline(y,col,windows=true){\n    let x=-1\n    while(x<w){\n      const width=rand(7,18),height=rand(10,35)\n      rect(x,y-height,width+1,height+1,col)\n      rect(x+2,y-height-3,width*.45,3,col)\n      if(random()<.35)rect(x+width*.45,y-height-10,1,9,col)\n      if(windows)for(let j=2;j<height-3;j+=4)for(let k=2;k<width-2;k+=4)if(random()<.48)rect(x+k,y-height+j,2,1.6,random()<.65?gold:ocean)\n      x+=width\n    }\n    rect(0,y,w,102-y,col)\n  }\n\n  function castle(){\n    sky(is(/horror|ghost|vampire|midnight|nightfall/))\n    mountains(63,37,distant,true);mountains(67,18,land)\n    sea(68)\n    const x=w*.67\n    poly(dark,x-71,76,x-42,58,x+30,53,x+78,76)\n    poly(land,x-53,73,x-26,52,x+6,55,x+42,72)\n    for(let i=0;i<12;i++)pine(x+rand(-58,57),rand(64,73),rand(7,18),dark)\n    function spire(X,top,h,r){\n      rect(X-r,top,2*r,h,dark)\n      rect(X-r+2,top+2,r-.5,h-2,distant)\n      rect(X-r+1,top+2,1,h-3,haze)\n      rect(X-r-2,top-3,2*r+4,5,dark)\n      poly(dark,X,top-r*2.35,X+r+3,top-2,X-r-3,top-2)\n      poly(orange,X,top-r*2.12,X-1,top-4,X-r-1,top-4)\n      for(let y=top+5;y<top+h-3;y+=7){rect(X-3,y,2,4,dark);rect(X+2,y,2,4,gold)}\n    }\n    flags(x,4);spire(x,29,33,9);spire(x-16,42,20,6);spire(x+16,37,26,5)\n    rect(x-20,50,40,14,dark);rect(x-18,53,33,11,land)\n    for(let j=-20;j<18;j+=5)rect(x+j,48,3,5,dark)\n    oval(x,59,5,6,dark);rect(x-5,59,10,7,dark);rect(x-2,57,4,8,gold)\n    spire(x-23,50,17,5);spire(x+23,47,19,5)\n    headland(true)\n    pine(w-5,99,53,dark);pine(w-22,103,31,dark)\n    for(let i=0;i<5;i++){const X=mid+rand(-35,4),Y=rand(12,32);line(X-3,Y,X,Y+2,dark);line(X,Y+2,X+3,Y-1,dark)}\n  }\n  function harbor(){\n    sky();mountains(64,21,distant);sea(63)\n    const x=w*.59\n    const mast=(dx,y,width)=>{\n      rect(x+dx,y,2,76-y,dark)\n      line(x+dx,y+4,x+dx-width-3,67,dark)\n      for(let k=0;k<2;k++){\n        const v=y+6+k*(66-y)/2,a=width*(k?.97:.69),h=(66-y)/2-2\n        rect(x+dx-a-1,v,2*a+2,2,dark)\n        poly(haze,x+dx-a,v+2,x+dx+a,v+2,x+dx+a+3,v+h,x+dx-a-3,v+h)\n        poly(orange,x+dx+a-5,v+2,x+dx+a,v+2,x+dx+a+3,v+h,x+dx+a-4,v+h)\n        rect(x+dx-a-2,v+h,2*a+5,1,dark)\n      }\n      flags(x+dx,y-7)\n    }\n    mast(-24,31,9);mast(0,13,12);mast(24,34,9)\n    line(x+1,15,x+45,68,dark);line(x+43,70,x+53,63,dark,2)\n    poly(dark,x-42,62,x-29,65,x-24,70,x+28,70,x+48,65,x+32,83,x-29,83)\n    rect(x-30,73,60,2,orange)\n    for(let i=-25;i<=25;i+=7)rect(x+i,77,3,2,gold)\n    for(let i=0;i<18;i++)rect(x+rand(-42,42),rand(82,90),rand(3,12),1,light)\n    for(const X of [0,w-2]){\n      const dir=X?-1:1\n      oval(X,98,w*.21,17,dark)\n      line(X+dir*10,91,X+dir*24,39,dark,5)\n      for(let i=-2;i<=2;i++){\n        const a=X+dir*25,b=40\n        poly(dark,a,b,a+dir*i*11,b-10+Math.abs(i)*3,a+dir*i*16,b+3+Math.abs(i)*4,a+dir*i*9,b-1)\n      }\n    }\n    sprite('player',w*.15,88,23)\n  }\n  function golf(){\n    sky();mountains(60,33,distant,true)\n    const turf=few?ocean:mix(ocean,gold,.3)\n    rect(0,58,w,42,turf)\n    for(let i=0;i<44;i++)pine(rand(0,w),rand(55,66),rand(7,22),land)\n    oval(mid,67,w*.7,11,turf)\n    oval(mid,92,w*.73,24,land)\n    oval(w*.69,74,w*.35,11,haze)\n    oval(w*.68,72,w*.36,10,turf)\n    const x=w*.69\n    oval(x,75,6,1.6,dark);rect(x,19,2,56,dark);rect(x,19,1,52,light)\n    poly(dark,x+2,18,x+31,25,x+2,33)\n    poly(orange,x+3,20,x+26,25,x+3,31)\n    poly(light,x+3,20,x+14,22,x+3,23)\n    oval(w*.29,93,w*.28,10,turf)\n    const a=w*.32\n    oval(a+2,89,17,2,land);rect(a-2,79,4,10,orange);rect(a-4,78,8,3,dark)\n    oval(a,68,13,13,dark);oval(a,68,12,12,light)\n    for(let i=0;i<10;i++){\n      const t=i*.53+1;rect(a+Math.cos(t)*8,68+Math.sin(t)*8,1.6,1.6,distant)\n    }\n    sparkle(a-9,57,4)\n    grass(0,89,w,9,dark,Math.floor(w/9))\n    for(const dir of [0,1]){const X=dir?w-7:4;pine(X,90,57,dark);pine(X+(dir?-11:11),92,32,dark)}\n  }\n  function road(){\n    sky();mountains(60,25,distant,true);skyline(66,land)\n    rect(0,65,w,35,dark);rect(0,69,w,1,orange)\n    for(let i=0;i<21;i++)rect(rand(0,w),rand(73,98),rand(7,34),1,random()<.5?land:distant)\n    const x=mid+rand(-3,3),body=orange===dark?ocean:orange\n    oval(x,87,73,6,land)\n    poly(dark,x-64,49,x-35,49,x-19,31,x+19,31,x+40,49,x+59,55,x+69,72,x+66,81,x-64,81,x-70,65)\n    poly(body,x-61,53,x-32,52,x-17,34,x+17,34,x+39,52,x+59,58,x+65,71,x+62,77,x-61,77,x-66,62)\n    poly(dark,x-27,53,x-15,36,x+14,36,x+34,53)\n    poly(ocean,x-24,50,x-14,38,x-6,38,x-7,50)\n    poly(distant,x-4,38,x+14,38,x+27,50,x-4,50)\n    poly(light,x+3,38,x+10,38,x+20,50,x+14,50)\n    rect(x-61,54,95,2,gold);rect(x-29,65,58,4,dark)\n    rect(x-29,65,52,1,light);rect(x-18,58,8,2,dark)\n    rect(x-65,58,8,5,orange);rect(x+46,59,13,5,light)\n    rect(x-62,40,4,13,dark);rect(x-70,38,22,4,body)\n    for(const X of [x-42,x+39]){\n      oval(X,75,15,15,dark);oval(X,75,10,10,distant);oval(X,75,7,7,dark)\n      for(let i=0;i<6;i++)line(X,75,X+6*Math.cos(i*Math.PI/3),75+6*Math.sin(i*Math.PI/3),light,2)\n      oval(X,75,3,3,orange)\n    }\n    sparkle(x+59,61,4);line(x+64,61,w,56,haze);line(0,61,x-66,61,orange,2)\n  }\n  function orbit(){\n    rect(0,0,w,100,dark)\n    if(!fixed)for(let i=0;i<26;i++)rect(0,i*4,w,4,mix(dark,violet,Math.sin(i*.12)*.3))\n    for(let i=0;i<w*.52;i++)sparkle(rand(0,w),rand(2,97),i%15?0:rand(1,3),i%3?distant:light)\n    const x=w*.69,y=43,r=32\n    line(x-r*1.9,y+16,x+r*1.9,y-16,distant,4)\n    oval(x,y,r,r,orange);oval(x+3,y-1,r-3,r-2,gold)\n    for(let j=-3;j<=3;j++){\n      const a=Math.sqrt(r*r-j*j*64)\n      rect(x-a+2,y+8*j,a*1.92,rand(1,4),j%2?orange:haze)\n    }\n    oval(x-9,y+1,22,28,orange)\n    line(x-r*1.8,y+23,x+r*1.87,y-10,light,2);line(x-r*1.5,y+23,x+r*1.5,y-4,ocean,2)\n    const a=w*.34\n    poly(orange,a-24,64,a-60,79,a-29,73);poly(gold,a-24,64,a-49,75,a-24,70)\n    poly(dark,a-39,53,a-7,56,a+38,32,a+20,55,a-26,83,a-25,69)\n    poly(ocean,a-37,54,a-7,58,a+33,36,a+18,54,a-21,80,a-19,67)\n    poly(light,a-22,64,a+32,37,a+16,54,a-26,70)\n    poly(land,a+1,55,a+12,47,a+15,50,a+6,56)\n    oval(0,115,w*.55,30,land);oval(0,119,w*.55,32,dark)\n    sparkle(w*.12,24,4);sparkle(w*.87,72,4,gold)\n  }\n\n  function stage(){\n    rect(0,0,w,100,dark)\n    const span=Math.min(74,w*.31)\n    for(const sign of [-1,1]){\n      const a=mid+sign*span\n      poly(land,a-4,2,a+4,2,mid+34,80,mid-34,80)\n      for(let n=0;n<6;n++){\n        const X=mid+sign*(span+18+n*10)\n        rect(X-3,16+random()*16,6,64,n%2?orange:distant)\n      }\n      rect(a-14,42,28,42,dark);rect(a-12,44,24,38,distant)\n      for(const [y,r] of [[53,6],[71,10]]){\n        oval(a,y,r,r,dark);oval(a,y,r*.63,r*.63,land);oval(a,y,r*.33,r*.33,orange)\n      }\n      oval(a,6,6,4,gold)\n    }\n    for(let i=0;i<34;i++)sparkle(rand(0,w),rand(6,75),i%8?0:2,i%3?gold:ocean)\n    oval(mid,80,span,12,violet);oval(mid,78,span*.66,7,haze)\n    sprite('player',mid,78,44)\n    for(const sign of [-1,1]){\n      const X=mid+sign*span*.52,Y=sign>0?18:32\n      rect(X,Y,3,15,orange);rect(X,Y,10,3,orange);oval(X-3,Y+15,5,4,gold)\n    }\n    for(let x=0;x<w+14;x+=9){const y=rand(89,97);oval(x,y,5,6,dark);rect(x-6,y+4,13,14,dark);if(random()<.4)line(x,y+7,x-6,y-10,dark,3)}\n  }\n  function tiles(){\n    const half=Math.min(28,w*.113)\n    sky(true);mountains(57,25,distant)\n    function block(x,y,r,col){\n      const top=few?light:mix(col,light,.35),side=few?land:mix(col,dark,.46)\n      poly(dark,x-r-2,y,x,y-r*.51-2,x+r+2,y,x+r+2,y+r,x,y+r*1.5+2,x-r-2,y+r)\n      poly(col,x-r,y,x,y+r*.5,x,y+r*1.45,x-r,y+r*.94)\n      poly(side,x+r,y,x,y+r*.5,x,y+r*1.45,x+r,y+r*.94)\n      poly(top,x-r,y,x,y-r*.5,x+r,y,x,y+r*.5)\n      line(x-r,y,x,y+r*.5,light)\n      rect(x-r*.8,y+r*.22,2,r*.61,top)\n    }\n    for(let i=0;i<7;i++){\n      const X=mid+(i-3)*2*half,Y=62+random()*15\n      block(X,Y,half,i%2?ocean:violet)\n    }\n    block(mid-half,54,half,orange);block(mid+half,54,half,ocean)\n    block(mid,54+half*.5,half,gold)\n    sprite('player',mid,53,39)\n    for(const i of [-1,1]){\n      const X=mid+half*2.4*i\n      block(X,34,half*.55,i===1?gold:ocean)\n      sprite('goal',X,29,15)\n      sparkle(X+8,16,3);sparkle(mid+i*half*1.15,24,3)\n    }\n    for(let x=-8;x<w+25;x+=half*2)block(x,99,half,land)\n  }\n  function town(){\n    const train=is(/\\btrain|railway|locomotive|commut/)\n    sky(is(/detective|mystery|spy|noir|midnight/));mountains(62,22,distant);skyline(65,land)\n    rect(0,66,w,34,dark)\n    for(let i=0;i<w/5;i++)rect(rand(0,w),rand(68,99),rand(2,13),1,i%3?land:violet)\n    if(train){\n      rect(0,79,w,2,light)\n      for(let x=-8;x<w;x+=10)rect(x,81,5,3,land)\n      for(let x=w*.7-58;x>-60;x-=58){\n        rect(x,42,56,29,dark);rect(x+2,45,52,23,orange)\n        rect(x+1,44,54,3,gold);rect(x+1,63,54,2,haze)\n        for(let j=0;j<5;j++){rect(x+4+j*10,49,8,10,dark);rect(x+5+j*10,50,6,7,light)}\n        for(const a of [x+9,x+46]){oval(a,73,6,6,dark);oval(a,73,3,3,distant)}\n      }\n      const X=w*.7\n      rect(X,50,26,18,dark);rect(X+9,30,9,22,dark);rect(X+6,28,15,5,dark)\n      rect(X+3,51,22,5,orange);oval(X+23,53,4,4,gold)\n      oval(X+6,69,10,10,dark);oval(X+6,69,7,7,distant);oval(X+6,69,3,3,dark)\n      for(let n=0;n<8;n++)oval(X+12-n*6,24-n*2,3+n,2+n*.5,haze)\n    }else{\n      const x=mid+8\n      rect(x-42,26,84,56,dark);rect(x-38,30,76,49,distant)\n      rect(x-42,24,84,4,orange);rect(x-36,22,72,2,haze)\n      for(let a=-32;a<35;a+=13){rect(x+a,33,8,9,dark);rect(x+a+1,34,6,6,haze)}\n      rect(x-41,48,82,33,dark)\n      for(const n of [-1,1]){\n        rect(x+23*n-11,54,22,20,ocean);rect(x+23*n-10,56,20,11,haze)\n        for(let i=0;i<5;i++)rect(x+23*n-9+4*i,68-random()*5,3,6,orange)\n      }\n      rect(x-8,52,16,29,orange);rect(x-6,55,12,17,gold);rect(x+4,71,2,2,dark)\n      for(let i=0;i<11;i++){const X=x-44+i*8;rect(X,44,8,8,i%2?haze:orange);oval(X+4,52,4,2,i%2?haze:orange)}\n      sprite('player',x-33,85,26)\n      for(const sign of [-1,1]){\n        const X=x+sign*55\n        rect(X,35,3,52,dark);rect(X-3,32,9,12,dark);rect(X-2,34,7,8,gold);oval(X,88,11,1,land)\n      }\n    }\n  }\n  function stadium(){\n    sky(true)\n    // Floodlights over a bank of fans, with the actual game's player asset.\n    for(const side of [-1,1]){\n      const x=mid+side*w*.33\n      rect(x-1,17,3,35,dark)\n      rect(x-14,6,28,14,dark)\n      for(let i=-2;i<=2;i++)for(let j=0;j<2;j++)rect(x+i*5-2,8+5*j,4,4,haze)\n    }\n    rect(0,37,w,32,land)\n    for(let j=0;j<4;j++){\n      rect(0,38+j*7,w,2,dark)\n      for(let x=0;x<w;x+=4)rect(x,41+j*7,2,rand(1,4),[gold,ocean,light,orange,dark][Math.floor(random()*5)])\n    }\n    rect(0,65,w,3,light);rect(0,68,w,32,ocean)\n    for(let i=0;i<6;i++)rect(0,69+5*i,w,2,land)\n    oval(mid,84,43,11,light);oval(mid,84,39,9,ocean)\n    rect(mid-1,68,2,32,light);oval(mid,87,20,3,dark)\n    sprite('player',mid,86,60)\n    for(const side of [-1,1])sparkle(mid+side*32,26,4)\n  }\n  function glade(){\n    sky();mountains(61,40,distant,true)\n    for(let i=0;i<w*.23;i++)pine(rand(0,w),rand(58,72),rand(9,26),land)\n    rect(0,66,w,34,land)\n    oval(mid,91,w*.52,27,ocean);oval(mid,90,w*.48,19,land)\n    poly(gold,mid-8,66,mid+7,66,mid+36,80,mid+5,100,mid-49,100,mid+11,80)\n    grass(0,77,w,23,dark,Math.floor(w/10))\n    for(const sign of [-1,1]){\n      const x=sign<0?0:w\n      oval(x,105,w*.39,30,dark)\n      for(let i=0;i<8;i++)pine(x-sign*rand(1,w*.26),rand(74,95),rand(24,85),dark)\n      for(let i=0;i<7;i++){const a=x-sign*rand(0,w*.27),y=rand(80,98);rect(a,y,1,4,land);rect(a-1,y,3,2,i%2?orange:gold)}\n    }\n    const X=mid+w*.09\n    if(is(/mushroom|fantasy|magic/)){\n      rect(X-5,34,10,33,haze);oval(X,36,25,11,orange);oval(X,31,15,9,orange)\n      for(let i=0;i<4;i++)oval(X-15+i*9,rand(27,36),3,2,haze)\n    }else{\n      rect(X-2,47,5,26,dark);rect(X-15,43,27,7,dark);rect(X-14,44,24,3,gold)\n      poly(orange,X+8,41,X+17,46,X+8,51)\n    }\n    oval(mid-12,85,21,3,dark);sprite('player',mid-12,84,42)\n    for(let i=0;i<10;i++)sparkle(rand(mid-44,mid+42),rand(12,72),i%3?1:2,light)\n  }\n\n  if(is(/\\bgolf\\b|putting|fairway|tee off|putt\\b/))golf()\n  else if(is(/motorsport|racing|speedway|racecar|rally|grand prix/))road()\n  else if(is(/outer space|galax|cosmo|orbit|astron|airplane|alien|starship|spaceship|spacecraft|planet|shooter/))orbit()\n  else if(is(/music|pop star|drums|dance|rhythm|concert|karaoke/))stage()\n  else if(is(/pirate|harbor|sailboat|voyage|ocean|island|swimming|undersea/))harbor()\n  else if(is(/sports|soccer|basketball|baseball|volleyball|wrestling|martial arts|sumo|fitness|marathon|tennis|football|ping.pong/))stadium()\n  else if(is(/puzzle|\\bboard\\b|robot|chess|trivia|checkers|reversi|mahjong|pinball|slots|\\btable\\b|card game|\\bword\\b|education/))tiles()\n  else if(is(/simulation|online sim|bookstore|train|town|high school|junior high|detective|architecture|shop|convenience store|dating|lawyer|stocks|spy|mystery|city|café|cafe|company|fashion/))town()\n  else if(is(/rpg|dungeon|castle|horror|medieval|samurai|ninja|ogre|historical|kingdom|sword|dragon|princess/))castle()\n  else glade()\n  c.restore()\n}\nfunction screenInk(settings){\n  const theme=Array.isArray(settings.theme)?settings.theme.filter(s=>/^#[a-f\\d]{6}$/i.test(s)):[];\n  const luminance=color=>[1,3,5].reduce((n,k,i)=>{\n    const v=parseInt(color.slice(k,k+2),16)/255;\n    return n+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4);\n  },0);\n  const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);\n  const palette=settings.fixed||settings.displayRules?.palette;\n  const swatches=[...new Set([...theme,...(palette||[])])];\n  let bg=theme[0]||'#111429',ink=theme[1]||'#fff9ed';\n  if(contrast(bg,ink)<4.5){\n    const ordered=swatches.slice().sort((a,b)=>luminance(a)-luminance(b));\n    bg=ordered[0]||'#101426';ink=ordered.at(-1)||'#fff9ed';\n    if(contrast(bg,ink)<3){bg='#0f1223';ink='#fff9ec'}\n  }\n  const accent=[theme[4],theme[2],theme[3]].find(c=>c&&c!==ink&&contrast(bg,c)>4.2)||ink;\n  const trim=[theme[2],theme[3],theme[5]].find(c=>c&&c!==accent&&contrast(bg,c)>2.6)||accent;\n  return {bg,ink,accent,trim,theme:theme.length>=6?theme:[bg,ink,trim,accent,accent,trim]};\n}\nfunction nativeText(guide,pixel){\n  const round=Math.round;\n  // Each byte is one row of a five by seven character. The small type is\n  // drawn at whole multiples of a pixel, even on handheld displays.\n  const glyph={\n    A:'0e11111f111111',B:'1e11111e11111e',C:'0f10101010100f',D:'1e11111111111e',\n    E:'1f10101e10101f',F:'1f10101e101010',G:'0f10101311110f',H:'1111111f111111',\n    I:'0e04040404040e',J:'0702020212120c',K:'11121418141211',L:'1010101010101f',\n    M:'111b1515111111',N:'11191515131111',O:'0e11111111110e',P:'1e11111e101010',\n    Q:'0e11111115120d',R:'1e11111e141211',S:'0f10100e01011e',T:'1f040404040404',\n    U:'1111111111110e',V:'11111111110a04',W:'1111111515150a',X:'11110a040a1111',\n    Y:'11110a04040404',Z:'1f01020408101f',\n    0:'0e11131519110e',1:'040c040404040e',2:'0e11010204081f',3:'1e01010e01011e',\n    4:'02060a121f0202',5:'1f10101e01011e',6:'0e10101e11110e',7:'1f010204080808',\n    8:'0e11110e11110e',9:'0e11110f01010e',\n    a:'00000e010f110f',b:'10101e1111111e',c:'00000f1010100f',d:'01010f1111110f',\n    e:'00000e111f100e',f:'0609081c080808',g:'00000f110f010e',h:'10101e11111111',\n    i:'04000c0404040e',j:'0200060202120c',k:'10101214181412',l:'0c04040404040e',\n    m:'00001a15151515',n:'00001e11111111',o:'00000e1111110e',p:'00001e111e1010',\n    q:'00000f110f0101',r:'00001619101010',s:'00000f100e011e',t:'08081e08080906',\n    u:'0000111111110f',v:'00001111110a04',w:'0000111115150a',x:'0000110a040a11',\n    y:'000011110f010e',z:'00001f0204081f',\n    '.':'00000000000004',',':'00000000000408','!':'04040404040004','?':'0e110102040004',\n    ':':'00040000000400',';':'00040000000408','-':'0000001f000000','+':'0004041f040400',\n    '=':'00001f001f0000','/':'01010204081010','\\\\':'10100804020101','×':'0000110a040a11',\n    '(': '02040808080402',')':'08040202020408','[':'0e08080808080e',']':'0e02020202020e',\n    \"'\":'04040800000000','\"':'0a0a0000000000','&':'0c12140815120d','%':'19190204081313',\n    '$':'040f140e051e04','#':'0a0a1f0a1f0a0a','_':'0000000000001f','*':'00150e1f0e1500',\n    '<':'01020408040201','>':'10080402040810','|':'04040404040404','@':'0e11171517100e',\n    '←':'0004081f080400','→':'0004021f020400','↑':'040e1504040404','↓':'04040404150e04',\n    '·':'00000004000000','•':'00000e0e0e0000'\n  };\n  const alias={'’':\"'\",'‘':\"'\",'“':'\"','”':'\"','–':'-','—':'-','−':'-'};\n  const advance=ch=>ch===' '?4:\".,:;!'|\".includes(ch)?3:'ilI[]()'.includes(ch)?4:glyph[ch]?6:8;\n  const chars=text=>Array.from(text,ch=>alias[ch]||ch);\n  const font=(size,bold)=> (bold?'900 ':'600 ')+round(size*9)+'px system-ui, sans-serif';\n  function width(text,size,bold){\n    if(pixel)return (chars(text).reduce((n,ch)=>n+advance(ch),0)-1)*size;\n    guide.font=font(size,bold);\n    return Math.ceil(guide.measureText(text).width);\n  }\n  function write(c,text,x,y,size,color,bold=false,center=false){\n    if(center)x=round(x-width(text,size,bold)/2);\n    c.fillStyle=color;\n    if(!pixel){\n      c.font=font(size,bold);c.textBaseline='middle';c.fillText(text,x,y+3.5*size);\n      return;\n    }\n    for(const ch of chars(text)){\n      const shape=glyph[ch],step=advance(ch);\n      if(shape){\n        const offset=step===3?2:step===4?1:0;\n        for(let row=0;row<7;row++){\n          const bits=parseInt(shape.slice(row*2,row*2+2),16);\n          for(let col=0;col<5;col++)if(bits&(16>>col))c.fillRect(x+(col-offset)*size,y+row*size,size,size);\n        }\n      }else if(ch!==' '){\n        // Keep non-Latin names and symbols legible on the native grid.\n        c.font=font(size,bold);c.textBaseline='middle';c.fillText(ch,x,y+3.5*size,7*size);\n      }\n      x+=step*size;\n    }\n  }\n  function wrap(text,limit,size,bold=false){\n    const lines=[];\n    let line='';\n    for(const word of text.split(/\\s+/)){\n      if(line&&width(line+' '+word,size,bold)>limit){lines.push(line);line=''}\n      if(width(word,size,bold)<=limit){line+=(line?' ':'')+word;continue}\n      for(const ch of word){\n        if(line&&width(line+ch,size,bold)>limit){lines.push(line);line=''}\n        line+=ch;\n      }\n    }\n    if(line)lines.push(line);\n    return lines;\n  }\n  return {width,write,wrap};\n}\nfunction paintOpening(titleArt,pageArt,settings,style,title,sections,next,play,pixel){\n  const W=titleArt.width,H=titleArt.height,S=Math.min(W,H);\n  const {bg,ink,accent,trim}=style;\n  const filter=displayFilter(settings);\n  const cover=titleArt.getContext('2d'),guide=pageArt.getContext('2d');\n  const round=Math.round,unit=Math.max(1,round(S/220));\n  const {width,write,wrap}=nativeText(guide,pixel);\n  // Keep the visible prompt at caption size. The transparent hit area is\n  // deliberately more generous for touch, mouse and keyboard navigation.\n  function playPrompt(label,y){\n    const size=unit,word=pixel?label.toUpperCase():label;\n    const line=width(word,size,true),left=round((W-line)/2),top=y+round(3*size);\n    const w=Math.min(W,Math.max(line+22*size,round(W*.34)));\n    const h=Math.min(H-y,Math.max(17*unit,round(H*.14)));\n    Object.assign(play.style,{left:(W-w)/W*50+'%',top:y/H*100+'%',width:w/W*100+'%',height:h/H*100+'%'});\n    const paint=()=>{\n      const color=play.matches(':hover')||play.matches(':focus-visible')?ink:accent;\n      write(guide,word,left,top,size,color,true);\n      for(let i=0;i<4;i++)guide.fillRect(left+(i-7)*size,top+i*size,size,(7-2*i)*size);\n      filter(guide);\n    };\n    play.onpointerenter=play.onpointerleave=play.onfocus=play.onblur=paint;paint();\n  }\n  function paintTitle(){\n    const heading=pixel?title.toUpperCase():title;\n    let scale=Math.max(1,Math.floor(Math.min(H*.15,W*.16)/7)),lines;\n    for(;scale>=1;scale--){\n      lines=wrap(heading,W*.89,scale,true);\n      if(lines.length*9*scale<=H*.285&&lines.length<=2&&heading.split(' ').every(w=>width(w,scale,true)<=W*.89))break;\n    }\n    if(!scale){\n      scale=1;\n      lines=wrap(heading,W*.92,scale,true);\n    }\n    drawTitleArt(cover,W,H,settings,style);\n    // A long unbroken title can take more than two rows on a handheld.\n    // Compress only its line spacing, keeping every glyph on the pixel grid.\n    const leading=Math.min(9*scale,Math.floor((H*.31-7*scale)/Math.max(1,lines.length-1)));\n    const titleY=Math.max(1,round((H*.32-7*scale-leading*(lines.length-1))/2));\n    lines.forEach((line,i)=>{\n      const top=titleY+i*leading;\n      if(leading>7*scale||lines.length===1)write(cover,line,W/2,top+Math.max(1,round(scale*.7)),scale,trim,true,true);\n      write(cover,line,W/2,top,scale,ink,true,true);\n    });\n    const prompt=pixel?'PRESS ENTER OR CLICK':'Press Enter or click';\n    const cueSize=pixel?Math.max(1,Math.min(unit,Math.floor(W/136))):Math.min(W/136,H/260);\n    write(cover,prompt,W/2,round(H*.867-3.5*cueSize),cueSize,ink,false,true);\n    Object.assign(next.style,{inset:'0',width:'100%',height:'100%'});\n    filter(cover);\n  }\n  if(settings.features?.title!==false)paintTitle();\n  if(settings.features?.guide===false)return [];\n\n  // Try one comfortable page. On tiny screens or with a longer guide, split\n  // between sections first, then at complete lines with a repeated heading.\n  const margin=round(W*.066),maxWidth=W-2*margin;\n  const big=Math.max(1,Math.floor(Math.min(H/104,W/82)));\n  const bodyTop=round(H*.05)+big*7+Math.max(6,round(H*.055));\n  const lineH=unit*10,sectionGap=unit*5;\n  const bottom=H-Math.max(17*unit,round(H*.14));\n  const capacity=Math.max(lineH*2,bottom-bodyTop-unit*4);\n  const pages=[[]];\n  let used=0;\n  for(const [label,text] of sections){\n    const rows=wrap(text,maxWidth,unit);\n    while(rows.length){\n      const need=(rows.length+1)*lineH;\n      if(used&&(capacity-used<sectionGap+2*lineH||need<=capacity&&used+sectionGap+need>capacity)){\n        pages.push([]);used=0;\n      }\n      if(used)used+=sectionGap;\n      const chunk=rows.splice(0,Math.max(1,Math.floor((capacity-used)/lineH)-1));\n      pages.at(-1).push({label,chunk,offset:used});\n      used+=(chunk.length+1)*lineH;\n    }\n  }\n  return pages.map((blocks,index)=>()=>{\n    guide.fillStyle=bg;guide.fillRect(0,0,W,H);\n    const top=round(H*.045);\n    write(guide,'HOW TO PLAY',W/2,top,big,ink,true,true);\n    guide.fillStyle=trim;guide.fillRect(margin,bodyTop-5*unit,maxWidth,unit);\n    const last=blocks.at(-1),spare=capacity-last.offset-(last.chunk.length+1)*lineH;\n    const gap=Math.max(0,Math.floor(spare/(blocks.length+1)));\n    blocks.forEach(({label,offset,chunk},i)=>{\n      const y=bodyTop+offset+gap*(i+1);\n      write(guide,label.toUpperCase(),margin,y,unit,accent,true);\n      chunk.forEach((line,row)=>write(guide,line,margin,y+(row+1)*lineH,unit,ink));\n    });\n    if(pages.length>1)write(guide,(index+1)+'/'+pages.length,margin,bottom+4*unit,unit,trim);\n    playPrompt(index===pages.length-1?'Play':'Next',bottom);\n  });\n}\nfunction installIntro(container,settings,onPlay,paintOpening){\n  const doc=document,meta=doc.documentElement.dataset,screen=doc.getElementById('screen');\n  const make=(tag,id,parent,text)=>{\n    const node=doc.createElement(tag);\n    if(id)node.id=id;\n    if(text)node.textContent=text;\n    parent.append(node);\n    return node;\n  };\n  const clean=value=>typeof value==='string'?value.trim().replace(/\\s+/g,' '):'';\n  const title=clean(settings.title),goal=clean(settings.objective),controls=clean(settings.controls);\n  const hasTitle=settings.features?.title!==false,hasGuide=settings.features?.guide!==false;\n  if(!hasTitle&&!hasGuide){meta.playState='playing';onPlay();return {dismiss(){}}}\n  if(!title||(hasGuide&&(!goal||!controls)))throw Error('The game needs a title, goal and controls before play.');\n  const style=screenInk(settings),{bg,ink,accent,trim}=style;\n  const root=make('section','gameIntro',container);\n  root.setAttribute('aria-label',title);\n  for(const [key,value] of Object.entries({bg,ink,accent,trim}))root.style.setProperty('--intro-'+key,value);\n  // Both pages have the exact dimensions of the game's drawing surface.\n  // The DOM holds accessible text and click targets only. No browser text is\n  // painted over either picture, including on a high-DPI desktop.\n  const pixel=settings.displayRules?.scaling!=='smooth';\n  root.className=pixel?'introPixel':'';\n  const css=make('style','introStyle',root);\n  css.textContent=[\n    '#gameIntro{position:absolute;inset:0;overflow:hidden;z-index:20;background:var(--intro-bg);isolation:isolate}',\n    '#gameIntro [hidden]{display:none!important}',\n    '#gameIntro #titleScreen,#gameIntro #instructionScreen,#gameIntro #howToPlay{display:block;position:absolute;inset:0;width:100%;height:100%;padding:0;margin:0;pointer-events:none}',\n    '#gameIntro.introPixel canvas{image-rendering:pixelated}',\n    '#gameIntro .spoken{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}',\n    '#gameIntro #introNext,#gameIntro #introPlay{margin:0;padding:0;position:absolute;display:block;pointer-events:auto;touch-action:manipulation;overflow:hidden;box-sizing:border-box;cursor:pointer;color:transparent;background:transparent;border:0;outline:0;box-shadow:none;border-radius:0}',\n    '#gameIntro button:focus-visible{outline:0}'\n  ].join('\\n');\n  const titleArt=make('canvas','titleScreen',root);\n  titleArt.setAttribute('role','img');titleArt.setAttribute('aria-label',title);\n  const W=titleArt.width=screen.width,H=titleArt.height=screen.height;\n  const next=make('button','introNext',root,'Press Enter or click');\n  next.type='button';next.setAttribute('aria-label',hasGuide?'Continue to instructions':'Play');\n  next.setAttribute('aria-keyshortcuts','Enter Space');\n  const guide=make('section','howToPlay',root);\n  guide.setAttribute('aria-label','How to play');guide.hidden=true;\n  const pageArt=make('canvas','instructionScreen',guide);\n  pageArt.width=W;pageArt.height=H;pageArt.setAttribute('aria-hidden','true');\n  const lesson=make('div','lesson',guide);lesson.className='spoken';\n  const heading=make('h1','introHeading',lesson,'How to play');\n  heading.tabIndex=-1;\n  const sections=[];\n  function explain(label,id,text){\n    sections.push([label,text]);make('h2','',lesson,label);make('p',id,lesson,text);\n  }\n  explain('Goal','introGoal',goal);\n  const hint=clean(settings.firstMove)||clean(settings.identity?.mechanics);\n  if(settings.guideVersion===1)root.dataset.firstMove='required';\n  if(hint&&hint!==goal&&hint!==controls)explain(settings.firstMove?'First move':'How it works','introHint',hint);\n  explain('Controls','introControls',controls);\n  const play=make('button','introPlay',guide,'Play');\n  play.type='button';play.setAttribute('aria-keyshortcuts','Enter Space');\n  const pages=paintOpening(titleArt,pageArt,settings,style,title,sections,next,play,pixel);\n  let page=0;\n  const showPage=index=>{\n    page=index;\n    const label=index<pages.length-1?'Next':'Play';\n    play.textContent=label;play.setAttribute('aria-label',label);\n    guide.dataset.page=String(page+1);guide.dataset.pages=String(pages.length);\n    pages[index]();\n  };\n  if(!hasTitle){titleArt.remove();next.remove()}\n  if(!hasGuide)guide.remove();\n  const events=new AbortController();\n  const suppress=e=>{e.preventDefault();e.stopImmediatePropagation()};\n  function showHelp(help){\n    titleArt.hidden=next.hidden=help;guide.hidden=!help;\n    meta.playState=help?'instructions':'title';\n    if(help)showPage(0);\n    (help?heading:next).focus({preventScroll:true});\n  }\n  function dismiss(){\n    events.abort();root.remove();\n  }\n  function begin(){\n    if(!root.isConnected)return;\n    if(guide.hidden&&hasGuide)return showHelp(true);\n    if(hasGuide&&page<pages.length-1)return showPage(page+1);\n    dismiss();meta.playState='playing';onPlay();\n  }\n  next.onclick=begin;\n  play.onclick=e=>{if(e.detail<=1)begin()};\n  // Only an explicit action goes forward. Do not pass a tap or the key that\n  // closed the lesson to the game. A held key never confirms both pages.\n  function key(e){\n    if(e.altKey||e.ctrlKey||e.metaKey||e.code==='F11'||e.code==='Tab')return;\n    suppress(e);\n    if(e.type!=='keydown'||e.repeat||e.isComposing)return;\n    if(e.code==='Escape'&&!guide.hidden)return page?showPage(page-1):hasTitle&&showHelp(false);\n    if(!['Enter','NumpadEnter','Space'].includes(e.code))return;\n    if(!hasGuide||(!guide.hidden&&page===pages.length-1)){\n      // The closing key may still be held when the first game frame arrives.\n      const release=new AbortController(),opts={capture:true,signal:release.signal};\n      const held=ev=>{\n        if(ev.code!==e.code)return;\n        if(ev.type==='keydown'&&!ev.repeat){release.abort();return}\n        suppress(ev);if(ev.type==='keyup')release.abort();\n      };\n      window.addEventListener('keydown',held,opts);window.addEventListener('keyup',held,opts);\n      // Losing focus on the removed button is not a window blur.\n      window.addEventListener('blur',()=>release.abort(),{signal:release.signal});\n    }\n    begin();\n  }\n  for(const type of ['keydown','keyup'])window.addEventListener(type,key,{capture:true,signal:events.signal});\n  for(const type of ['pointerdown','pointermove','pointerup','pointercancel','click']){\n    screen.addEventListener(type,suppress,{capture:true,signal:events.signal});\n  }\n  showHelp(!hasTitle);\n  return {dismiss};\n}\nreturn (container,settings,onPlay)=>installIntro(container,settings,onPlay,paintOpening)})()";
const journeySource=()=>"(()=>{\nfunction displayFilter(settings){\n  const {width,height,display,displayRules:rules}=settings;\n  let colors,quant,tiles,levels;\n  if(rules?.channelBits&&rules.channelBits<8){\n    const peak=(1<<rules.channelBits)-1;\n    levels=Uint8Array.from({length:256},(_,i)=>Math.round(Math.round(i*peak/255)*255/peak));\n  }\n  if (settings.fixed) {\n    colors = settings.fixed.map(hex => [1,3,5].map(k => parseInt(hex.slice(k,k+2),16)));\n    quant = new Int16Array(32768).fill(-1);\n    const cells=rules?.cells||(['NES','Game Boy Color'].includes(display)?{w:8,h:8,max:4}:null);\n    if(cells)tiles={cells,\n      indices:new Uint8Array(width*height),counts:new Uint8Array(colors.length),nearest:new Uint8Array(colors.length),\n      distances:colors.map(a=>colors.map(b=>a.reduce((d,c,i)=>d+(c-b[i])**2,0)))\n    };\n  }\n  function reduceTiles(pixels){\n    const {counts,indices,nearest,distances,cells}=tiles;\n    // Quantize less-used shades to the surviving colors in this row or tile.\n    for(let y=0;y<height;y+=cells.h)for(let x=0;x<width;x+=cells.w){\n      counts.fill(0);\n      let used=0;\n      for(let row=y;row<Math.min(y+cells.h,height);++row)\n        for(let col=x;col<Math.min(x+cells.w,width);++col)if(counts[indices[row*width+col]]++===0)used++;\n      if(used<=cells.max)continue;\n      const keep=[];\n      for(let k=0;k<cells.max;k++){\n        let best=0;\n        for(let i=1;i<counts.length;i++)if(counts[i]>counts[best])best=i;\n        keep.push(best);counts[best]=0;\n      }\n      for(let i=0;i<counts.length;i++){\n        nearest[i]=counts[i]?keep.reduce((a,b)=>distances[i][a]<=distances[i][b]?a:b):i;\n      }\n      for(let row=y;row<Math.min(y+cells.h,height);++row)for(let col=x;col<Math.min(x+cells.w,width);++col){\n        const offset=row*width+col,rgb=colors[nearest[indices[offset]]];\n        pixels[offset*4]=rgb[0];pixels[offset*4+1]=rgb[1];pixels[offset*4+2]=rgb[2];\n      }\n    }\n  }\n  return function mapColors(output) {\n    if (!quant&&!levels) return;\n    const pixels = output.getImageData(0, 0, width, height);\n    const u = pixels.data;\n    if(levels){\n      for(let i=0;i<u.length;i+=4){u[i]=levels[u[i]];u[i+1]=levels[u[i+1]];u[i+2]=levels[u[i+2]];}\n      output.putImageData(pixels,0,0);\n      return;\n    }\n    for (let i = 0; i < u.length; i += 4) {\n      const r = u[i], green = u[i+1], b = u[i+2];\n      const key = ((r>>3)<<10)|((green>>3)<<5)|(b>>3);\n      let j = quant[key];\n      if (j === -1) {\n        let best = Infinity;\n        for (let k = 0; k < colors.length; k++) {\n          const p = colors[k], d = (p[0]-r)**2 + (p[1]-green)**2 + (p[2]-b)**2;\n          if (d < best) { best = d; j = k; }\n        }\n        quant[key] = j;\n      }\n      const rgb = colors[j];\n      if(tiles)tiles.indices[i>>2]=j;\n      u[i] = rgb[0]; u[i+1] = rgb[1]; u[i+2] = rgb[2]; u[i+3] = 255;\n    }\n    if(tiles)reduceTiles(u);\n    output.putImageData(pixels, 0, 0);\n  };\n}\nfunction nativeText(guide,pixel){\n  const round=Math.round;\n  // Each byte is one row of a five by seven character. The small type is\n  // drawn at whole multiples of a pixel, even on handheld displays.\n  const glyph={\n    A:'0e11111f111111',B:'1e11111e11111e',C:'0f10101010100f',D:'1e11111111111e',\n    E:'1f10101e10101f',F:'1f10101e101010',G:'0f10101311110f',H:'1111111f111111',\n    I:'0e04040404040e',J:'0702020212120c',K:'11121418141211',L:'1010101010101f',\n    M:'111b1515111111',N:'11191515131111',O:'0e11111111110e',P:'1e11111e101010',\n    Q:'0e11111115120d',R:'1e11111e141211',S:'0f10100e01011e',T:'1f040404040404',\n    U:'1111111111110e',V:'11111111110a04',W:'1111111515150a',X:'11110a040a1111',\n    Y:'11110a04040404',Z:'1f01020408101f',\n    0:'0e11131519110e',1:'040c040404040e',2:'0e11010204081f',3:'1e01010e01011e',\n    4:'02060a121f0202',5:'1f10101e01011e',6:'0e10101e11110e',7:'1f010204080808',\n    8:'0e11110e11110e',9:'0e11110f01010e',\n    a:'00000e010f110f',b:'10101e1111111e',c:'00000f1010100f',d:'01010f1111110f',\n    e:'00000e111f100e',f:'0609081c080808',g:'00000f110f010e',h:'10101e11111111',\n    i:'04000c0404040e',j:'0200060202120c',k:'10101214181412',l:'0c04040404040e',\n    m:'00001a15151515',n:'00001e11111111',o:'00000e1111110e',p:'00001e111e1010',\n    q:'00000f110f0101',r:'00001619101010',s:'00000f100e011e',t:'08081e08080906',\n    u:'0000111111110f',v:'00001111110a04',w:'0000111115150a',x:'0000110a040a11',\n    y:'000011110f010e',z:'00001f0204081f',\n    '.':'00000000000004',',':'00000000000408','!':'04040404040004','?':'0e110102040004',\n    ':':'00040000000400',';':'00040000000408','-':'0000001f000000','+':'0004041f040400',\n    '=':'00001f001f0000','/':'01010204081010','\\\\':'10100804020101','×':'0000110a040a11',\n    '(': '02040808080402',')':'08040202020408','[':'0e08080808080e',']':'0e02020202020e',\n    \"'\":'04040800000000','\"':'0a0a0000000000','&':'0c12140815120d','%':'19190204081313',\n    '$':'040f140e051e04','#':'0a0a1f0a1f0a0a','_':'0000000000001f','*':'00150e1f0e1500',\n    '<':'01020408040201','>':'10080402040810','|':'04040404040404','@':'0e11171517100e',\n    '←':'0004081f080400','→':'0004021f020400','↑':'040e1504040404','↓':'04040404150e04',\n    '·':'00000004000000','•':'00000e0e0e0000'\n  };\n  const alias={'’':\"'\",'‘':\"'\",'“':'\"','”':'\"','–':'-','—':'-','−':'-'};\n  const advance=ch=>ch===' '?4:\".,:;!'|\".includes(ch)?3:'ilI[]()'.includes(ch)?4:glyph[ch]?6:8;\n  const chars=text=>Array.from(text,ch=>alias[ch]||ch);\n  const font=(size,bold)=> (bold?'900 ':'600 ')+round(size*9)+'px system-ui, sans-serif';\n  function width(text,size,bold){\n    if(pixel)return (chars(text).reduce((n,ch)=>n+advance(ch),0)-1)*size;\n    guide.font=font(size,bold);\n    return Math.ceil(guide.measureText(text).width);\n  }\n  function write(c,text,x,y,size,color,bold=false,center=false){\n    if(center)x=round(x-width(text,size,bold)/2);\n    c.fillStyle=color;\n    if(!pixel){\n      c.font=font(size,bold);c.textBaseline='middle';c.fillText(text,x,y+3.5*size);\n      return;\n    }\n    for(const ch of chars(text)){\n      const shape=glyph[ch],step=advance(ch);\n      if(shape){\n        const offset=step===3?2:step===4?1:0;\n        for(let row=0;row<7;row++){\n          const bits=parseInt(shape.slice(row*2,row*2+2),16);\n          for(let col=0;col<5;col++)if(bits&(16>>col))c.fillRect(x+(col-offset)*size,y+row*size,size,size);\n        }\n      }else if(ch!==' '){\n        // Keep non-Latin names and symbols legible on the native grid.\n        c.font=font(size,bold);c.textBaseline='middle';c.fillText(ch,x,y+3.5*size,7*size);\n      }\n      x+=step*size;\n    }\n  }\n  function wrap(text,limit,size,bold=false){\n    const lines=[];\n    let line='';\n    for(const word of text.split(/\\s+/)){\n      if(line&&width(line+' '+word,size,bold)>limit){lines.push(line);line=''}\n      if(width(word,size,bold)<=limit){line+=(line?' ':'')+word;continue}\n      for(const ch of word){\n        if(line&&width(line+ch,size,bold)>limit){lines.push(line);line=''}\n        line+=ch;\n      }\n    }\n    if(line)lines.push(line);\n    return lines;\n  }\n  return {width,write,wrap};\n}\nfunction screenInk(settings){\n  const theme=Array.isArray(settings.theme)?settings.theme.filter(s=>/^#[a-f\\d]{6}$/i.test(s)):[];\n  const luminance=color=>[1,3,5].reduce((n,k,i)=>{\n    const v=parseInt(color.slice(k,k+2),16)/255;\n    return n+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4);\n  },0);\n  const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);\n  const palette=settings.fixed||settings.displayRules?.palette;\n  const swatches=[...new Set([...theme,...(palette||[])])];\n  let bg=theme[0]||'#111429',ink=theme[1]||'#fff9ed';\n  if(contrast(bg,ink)<4.5){\n    const ordered=swatches.slice().sort((a,b)=>luminance(a)-luminance(b));\n    bg=ordered[0]||'#101426';ink=ordered.at(-1)||'#fff9ed';\n    if(contrast(bg,ink)<3){bg='#0f1223';ink='#fff9ec'}\n  }\n  const accent=[theme[4],theme[2],theme[3]].find(c=>c&&c!==ink&&contrast(bg,c)>4.2)||ink;\n  const trim=[theme[2],theme[3],theme[5]].find(c=>c&&c!==accent&&contrast(bg,c)>2.6)||accent;\n  return {bg,ink,accent,trim,theme:theme.length>=6?theme:[bg,ink,trim,accent,accent,trim]};\n}\nfunction showResult(viewport,settings,{stage,won,summary},onAction){\n  const doc=document,meta=doc.documentElement.dataset,screen=doc.getElementById('screen');\n  const flags=settings.features||{},stages=settings.stages||[];\n  // Compile has checked the author’s selection against these exact maps.\n  // The worker, pause menu and final result must all use the same length.\n  const count=stages.length||1;\n  const level=Math.max(1,Math.min(count,Math.floor(stage)||1));\n  const final=won&&level===count,credits=final&&flags.credits!==false;\n  const homeEnabled=flags.title!==false;\n  const clean=s=>typeof s==='string'?s.trim().replace(/\\s+/g,' '):'';\n  const {bg,ink,trim,accent}=screenInk(settings);\n  const make=(tag,id,parent)=>{\n    const el=doc.createElement(tag);\n    el.id=id;parent.append(el);return el;\n  };\n  const root=make('section','gameResult',viewport);\n  root.style.cssText='position:absolute;inset:0;overflow:hidden;isolation:isolate;z-index:20;background:'+bg;\n  const canvas=make('canvas','resultScreen',root);\n  canvas.setAttribute('aria-hidden','true');\n  const W=canvas.width=screen.width,H=canvas.height=screen.height,S=Math.min(W,H);\n  const pixel=settings.displayRules?.scaling!=='smooth';\n  canvas.style.cssText='display:block;width:100%;height:100%;pointer-events:none;image-rendering:'+(pixel?'pixelated':'auto');\n  const context=canvas.getContext('2d'),filter=displayFilter(settings);\n  const {width,write,wrap}=nativeText(context,pixel);\n  const transcript=make('div','resultText',root);\n  transcript.style.cssText='position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)';\n  transcript.setAttribute('aria-live','polite');\n  transcript.setAttribute('aria-atomic','true');\n  const button=id=>{\n    const el=make('button',id,root);\n    el.type='button';\n    el.style.cssText='all:unset;position:absolute;bottom:0;cursor:pointer;color:transparent;touch-action:manipulation;overflow:hidden;white-space:nowrap';\n    return el;\n  };\n  const next=button('resultNext'),home=homeEnabled?button('resultHome'):null;\n  next.setAttribute('aria-keyshortcuts','Enter Space');\n  if(home)home.textContent='Title';\n  const round=Math.round,unit=Math.max(1,round(S/220)),rowH=unit*10;\n  const headerH=round(H*.32),footerH=Math.max(17*unit,round(H*.15));\n  const available=Math.max(1,Math.floor((H-headerH-footerH-4*unit)/rowH));\n  const maxWidth=Math.floor(W*.88);\n  const clear=won&&!final;\n  const pages=[];\n  function section(phase,heading,blocks){\n    const start=pages.length;\n    let lines=[];\n    const flush=()=>{\n      pages.push({phase,heading,lines});\n      lines=[];\n    };\n    for(const block of blocks){\n      const rows=[];\n      for(const [text,color,bold] of block){\n        for(const value of wrap(clean(text),maxWidth,unit,bold))rows.push({value,color,bold});\n      }\n      if(!rows.length)continue;\n      // Keep a name with its role and a new challenge with its goal whenever\n      // possible. Long stories and many credits use as many pages as needed.\n      if(lines.length&&lines.length+rows.length>available&&rows.length<=available)flush();\n      rows[0].startsBlock=lines.length>0;\n      for(const row of rows){\n        if(lines.length===available)flush();\n        lines.push(row);\n      }\n    }\n    if(lines.length||pages.length===start)flush();\n    for(let i=start;i<pages.length;i++){\n      pages[i].index=i-start+1;\n      pages[i].total=pages.length-start;\n    }\n  }\n  const result=clean(summary);\n  if(!won){\n    const current=stages[level-1];\n    section('lost','Game over',[\n      [[current?.name,accent,true],[result,ink]],\n      [[current?.goal||settings.objective,ink]]\n    ]);\n  }else if(clear){\n    const target=stages[level];\n    section('stage-clear','Stage '+level+'/'+count+' clear',[\n      [[result,ink]],\n      [['Next · '+(clean(target?.name)||'Stage '+(level+1)),accent,true],[target?.goal,ink]]\n    ]);\n  }else{\n    const story=flags.ending!==false;\n    if(story||!credits){\n      section(story?'ending':'complete','Victory!',[\n        [[story?settings.ending:'',ink]],\n        [[result||settings.title,accent,true]]\n      ]);\n    }\n    if(credits){\n      const list=[];\n      if(!story)list.push([['Victory!',accent,true],[result,ink]]);\n      const byRole=new Map();\n      for(const credit of settings.credits||[]){\n        const role=clean(credit?.role)||'Team',name=clean(credit?.name);\n        if(!name)continue;\n        if(!byRole.has(role))byRole.set(role,new Set());\n        byRole.get(role).add(name);\n      }\n      for(const [role,team] of byRole)list.push([[role,accent,true],[[...team].join(', '),ink]]);\n      for(const item of settings.assetCredits||[]){\n        const source=[clean(item?.author),clean(item?.license)].filter(Boolean).join(' · ');\n        if(clean(item?.name)||source)list.push([[clean(item?.name)||'Art & sound',accent,true],[source,ink]]);\n      }\n      if(!byRole.size)list.unshift([[settings.title,ink,true]]);\n      section('credits','Credits',list);\n    }\n  }\n  let cursor=0,closed=false;\n  const px=(x,y,w,h,color)=>{\n    context.fillStyle=color;context.fillRect(round(x),round(y),round(w),round(h));\n  };\n  // Small cartridge-style badges. A cleared stage earns a star on the\n  // route. The final trophy and credits have their own silhouettes.\n  const marks={\n    trophy:['..aaaaaaaaa..','aaaaaaaaaaaaa','a.iaaaaaaaa.a','a.iaaaaaaaa.a','.aiaaaaaaaaa.','..iaaaaaaaa..','...iaaaaaa...','....iaaaa....','.....aaa.....','......a......','.....aaa.....','...ttttttt...','..iiiiiiiii..'],\n    star:['......a......','.....aaa.....','.....iaa.....','....iaaaa....','iiiaaaaaaaaaa','.iaaaaaaaaaa.','..iaaaaaaaa..','...iaaaaaa...','..iaaaaaaaa..','..iaaa.aaaa..','.iaa.....aaa.','.a.........a.'],\n    heart:['..iii...iii..','.iaaaa.aaaaa.','iaaaaaaaaaaaa','iaaaaaaaaaaaa','aa.aaaaaaa.aa','taaa.aaa.aaat','.taaaaaaaaat.','..taaa.aaat..','...taaaaat...','....taaat....','.....tat.....','......t......'],\n    film:['iiiiiiiiiiiii','i.aa.aaa.aa.i','iiiiiiiiiiiii','i.ttttttttt.i','i.ti......t.i','i.t.ii....t.i','i.t.iiii..t.i','i.t.ii....t.i','i.ti......t.i','i.ttttttttt.i','iiiiiiiiiiiii','i.aa.aaa.aa.i','iiiiiiiiiiiii']\n  };\n  function badge(view){\n    const key=view.phase==='credits'?'film':!won?'heart':clear?'star':'trophy';\n    const mark=marks[key],scale=Math.max(1,Math.floor(S/103)),cy=round(H*.125);\n    const colors={a:accent,i:ink,t:trim};\n    mark.forEach((line,y)=>[...line].forEach((ch,x)=>{\n      if(colors[ch])px((W-mark[0].length*scale)/2+x*scale,cy+(y-mark.length/2)*scale,scale,scale,colors[ch]);\n    }));\n    if(key==='star'){\n      const left=W/2-((count-1)*9+5)*scale/2;\n      for(let i=0;i<count;i++){\n        const x=left+i*9*scale,y=cy+9*scale;\n        px(x,y,5*scale,scale,i<level?accent:trim);\n        if(i>=level)px(x+scale,y,3*scale,scale,bg);\n      }\n    }else if(key==='trophy'||key==='film'){\n      for(const sign of [-1,1]){\n        for(let n=0;n<3;n++){\n          const x=W/2+sign*(13+n*7)*scale,y=cy+[-3,3,-5][n]*scale;\n          const radius=n===1?2:1;\n          px(x-radius*scale,y,(2*radius+1)*scale,scale,n===1?accent:trim);\n          px(x,y-radius*scale,scale,(2*radius+1)*scale,n===1?accent:trim);\n        }\n      }\n    }\n  }\n  function draw(){\n    if(closed)return;\n    const view=pages[cursor];\n    px(0,0,W,H,bg);\n    badge(view);\n    const heading=pixel?view.heading.toUpperCase():view.heading;\n    let size=Math.max(unit,Math.floor(S/98));\n    while(size>1&&width(heading,size,true)>maxWidth)size--;\n    write(context,heading,W/2,round(H*.246-3.5*size),size,ink,true,true);\n    const spare=H-headerH-footerH-view.lines.length*rowH;\n    const breaks=view.lines.filter(line=>line.startsBlock).length;\n    const gap=breaks?Math.min(rowH,Math.max(0,Math.floor((spare-2*unit)/breaks))):0;\n    let top=headerH+round((spare-gap*breaks)/2);\n    view.lines.forEach((line,i)=>{\n      if(line.startsBlock)top+=gap;\n      write(context,line.value,W/2,top+i*rowH,unit,line.color,line.bold,true);\n    });\n    if(view.total>1){\n      const countText=view.index+'/'+view.total;\n      write(context,countText,W-width(countText,unit)-4*unit,4*unit,unit,trim);\n    }\n    const pointer=home&&doc.activeElement===home?home:next;\n    function drawChoice(btn,center){\n      const title=pixel?btn.textContent.toUpperCase():btn.textContent;\n      const y=round(H-(footerH+7*unit)/2),x=round(center-width(title,unit,true)/2);\n      const color=pointer===btn?accent:ink;\n      write(context,title,x,y,unit,color,true);\n      if(pointer===btn)for(let i=0;i<4;i++)px(x+(i-7)*unit,y+i*unit,unit,(7-2*i)*unit,color);\n    }\n    drawChoice(next,W*(home ? .31 : .5));\n    if(home)drawChoice(home,W*.77);\n    filter(context);\n  }\n  function present(){\n    const v=pages[cursor],following=pages[cursor+1];\n    meta.playState=v.phase;\n    root.dataset.page=String(v.index);root.dataset.pages=String(v.total);\n    root.dataset.stage=String(level);\n    root.setAttribute('aria-label',v.heading);\n    transcript.textContent=[v.heading,...v.lines.map(line=>line.value)].join(' ');\n    next.textContent=following?(following.phase===v.phase?'Next':'Credits'):clear?'Next stage':won?'Play again':'Retry';\n    next.style.left='0';next.style.width=home?'60%':'100%';\n    next.style.height=footerH/H*100+'%';\n    if(home){home.style.left='60%';home.style.width='40%';home.style.height=next.style.height}\n    next.focus({preventScroll:true});draw();\n  }\n  const input=new AbortController(),listen={capture:true,signal:input.signal};\n  function dismiss(){\n    closed=true;input.abort();root.remove();\n  }\n  function activate(back=false){\n    if(closed)return;\n    if(!back&&cursor<pages.length-1){cursor++;present();return}\n    dismiss();onAction(back?'title':clear?'next':won?'replay':'retry');\n  }\n  const suppress=e=>{e.preventDefault();e.stopImmediatePropagation()};\n  for(const el of [next,home].filter(Boolean)){\n    el.addEventListener('pointermove',()=>{if(doc.activeElement!==el)el.focus({preventScroll:true})},{signal:input.signal});\n    for(const type of ['focus','blur'])el.addEventListener(type,draw,{signal:input.signal});\n    el.addEventListener('click',e=>{suppress(e);if(e.detail<=1)activate(el===home)},{signal:input.signal});\n  }\n  function key(e){\n    if(e.altKey||e.ctrlKey||e.metaKey||e.code==='F11')return;\n    suppress(e);\n    if(e.type!=='keydown'||e.repeat||e.isComposing)return;\n    if(['ArrowLeft','ArrowRight','Tab'].includes(e.code)){\n      (home&&doc.activeElement!==home?home:next).focus({preventScroll:true});return;\n    }\n    if(!['Enter','NumpadEnter','Space'].includes(e.code))return;\n    const back=home&&doc.activeElement===home;\n    if(back||cursor===pages.length-1){\n      // A held confirmation must not also fire, jump or restart in the\n      // following scene. A fresh press still works if focus was lost.\n      const gate=new AbortController(),opts={capture:true,signal:gate.signal};\n      const release=ev=>{\n        if(ev.code!==e.code)return;\n        if(ev.type==='keydown'&&!ev.repeat){gate.abort();return}\n        suppress(ev);if(ev.type==='keyup')gate.abort();\n      };\n      for(const type of ['keydown','keyup'])window.addEventListener(type,release,opts);\n      window.addEventListener('blur',()=>gate.abort(),{signal:gate.signal});\n    }\n    activate(back);\n  }\n  for(const type of ['keydown','keyup'])window.addEventListener(type,key,listen);\n  for(const type of ['pointerdown','pointerup','pointermove','pointercancel','click'])screen.addEventListener(type,suppress,listen);\n  present();\n  return {dismiss};\n}\nreturn showResult})()";
const stageCount=function stageCount(features){
 const n=features?.stages
 if(n===false)return 1
 if(n===true||n==null)return 3
 return Number.isInteger(n)&&n>=1&&n<=10?n:3
};
function validateGameFlow(source,count){
  const code=String(source).replace(/"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\x60(?:\\[\s\S]|[^\x60\\])*\x60|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,
    token=>token[0]==='/'?' ':'""');
  const stage=/\bg\s*\.\s*stage\b/;
  const withoutText=code.replace(/\b(?:fillText|strokeText|measureText)\s*\([^;]*?\)\s*(?=[;}\n]|$)/g,'');
  if(!stage.test(withoutText)||/\bg\s*\.\s*stage\s*(?:\+\+|--|=(?!=)|[+*/-]=)/.test(code))
    throw Error('Read g.stage to set up the current challenge. The runtime advances it.');
  if(count>1){
    // A stage alias used only inside a label does not change the game.
    const aliases=[];
    const rest=withoutText.replace(/\b([A-Za-z_$][\w$]*)\s*=\s*g\s*\.\s*stage\b(?:\s*-\s*1)?(?=\s*[,;\r\n])/g,
      (_,name)=>{aliases.push(name);return ' ';});
    const references=rest.match(/[A-Za-z_$][\w$]*/g)||[];
    if(!stage.test(rest)&&!aliases.some(name=>references.includes(name)))
      throw Error('Use g.stage to change playable rules or layout, not just the stage label.');
  }
  const complete=/\bg\s*\.\s*complete\s*\(\s*[^)\s]/;
  if(!complete.test(code))throw Error('Call g.complete with a short result when the stage goal is earned.');
  if(!/\b(?:held|pressed|pointer)\b/.test(code)||!/\b(?:if|switch)\s*\(|&&|\?[^.?]/.test(code)||
    /^\s*g\s*\.\s*complete\s*\(|\breturn\s+(?:\(\s*\w*\s*\)|\w+)\s*=>\s*\{?\s*g\s*\.\s*complete\s*\(/.test(code))
    throw Error('The player must earn completion with a real input and a reachable win condition.');
  return true;
}
function displayFilter(settings){
  const {width,height,display,displayRules:rules}=settings;
  let colors,quant,tiles,levels;
  if(rules?.channelBits&&rules.channelBits<8){
    const peak=(1<<rules.channelBits)-1;
    levels=Uint8Array.from({length:256},(_,i)=>Math.round(Math.round(i*peak/255)*255/peak));
  }
  if (settings.fixed) {
    colors = settings.fixed.map(hex => [1,3,5].map(k => parseInt(hex.slice(k,k+2),16)));
    quant = new Int16Array(32768).fill(-1);
    const cells=rules?.cells||(['NES','Game Boy Color'].includes(display)?{w:8,h:8,max:4}:null);
    if(cells)tiles={cells,
      indices:new Uint8Array(width*height),counts:new Uint8Array(colors.length),nearest:new Uint8Array(colors.length),
      distances:colors.map(a=>colors.map(b=>a.reduce((d,c,i)=>d+(c-b[i])**2,0)))
    };
  }
  function reduceTiles(pixels){
    const {counts,indices,nearest,distances,cells}=tiles;
    // Quantize less-used shades to the surviving colors in this row or tile.
    for(let y=0;y<height;y+=cells.h)for(let x=0;x<width;x+=cells.w){
      counts.fill(0);
      let used=0;
      for(let row=y;row<Math.min(y+cells.h,height);++row)
        for(let col=x;col<Math.min(x+cells.w,width);++col)if(counts[indices[row*width+col]]++===0)used++;
      if(used<=cells.max)continue;
      const keep=[];
      for(let k=0;k<cells.max;k++){
        let best=0;
        for(let i=1;i<counts.length;i++)if(counts[i]>counts[best])best=i;
        keep.push(best);counts[best]=0;
      }
      for(let i=0;i<counts.length;i++){
        nearest[i]=counts[i]?keep.reduce((a,b)=>distances[i][a]<=distances[i][b]?a:b):i;
      }
      for(let row=y;row<Math.min(y+cells.h,height);++row)for(let col=x;col<Math.min(x+cells.w,width);++col){
        const offset=row*width+col,rgb=colors[nearest[indices[offset]]];
        pixels[offset*4]=rgb[0];pixels[offset*4+1]=rgb[1];pixels[offset*4+2]=rgb[2];
      }
    }
  }
  return function mapColors(output) {
    if (!quant&&!levels) return;
    const pixels = output.getImageData(0, 0, width, height);
    const u = pixels.data;
    if(levels){
      for(let i=0;i<u.length;i+=4){u[i]=levels[u[i]];u[i+1]=levels[u[i+1]];u[i+2]=levels[u[i+2]];}
      output.putImageData(pixels,0,0);
      return;
    }
    for (let i = 0; i < u.length; i += 4) {
      const r = u[i], green = u[i+1], b = u[i+2];
      const key = ((r>>3)<<10)|((green>>3)<<5)|(b>>3);
      let j = quant[key];
      if (j === -1) {
        let best = Infinity;
        for (let k = 0; k < colors.length; k++) {
          const p = colors[k], d = (p[0]-r)**2 + (p[1]-green)**2 + (p[2]-b)**2;
          if (d < best) { best = d; j = k; }
        }
        quant[key] = j;
      }
      const rgb = colors[j];
      if(tiles)tiles.indices[i>>2]=j;
      u[i] = rgb[0]; u[i+1] = rgb[1]; u[i+2] = rgb[2]; u[i+3] = 255;
    }
    if(tiles)reduceTiles(u);
    output.putImageData(pixels, 0, 0);
  };
}
function scene2d(g,options={},onRender=()=>{}){
  const ctx=g.ctx,entities=[],lastHit=[],blocks=[];
  const depth=g.format==='depth',tile=options.tileSize||16;
  const mode=g.camera==='auto'?(options.camera||(depth?'isometric':'side')):g.camera;
  const view={x:options.x||0,y:options.y||0,zoom:options.zoom||1};
  const iso=mode==='isometric';
  let time=0,grid=[],legend={},follow;
  const project=(x,y,z=0)=>{
    x-=view.x;y-=view.y;
    return iso?{x:g.w/2+(x-y)*view.zoom,y:((x+y)/2-z)*view.zoom}:
      {x:x*view.zoom,y:(y-z)*view.zoom};
  };
  const unproject=(x,y)=>{
    if(iso)return {x:view.x+(y+(x-g.w/2)*.5)/view.zoom,y:view.y+(y-(x-g.w/2)*.5)/view.zoom};
    return {x:view.x+x/view.zoom,y:view.y+y/view.zoom};
  };
  const touch=(a,b)=>a!==b&&a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h;
  const inside=(a,x,y)=>x>=a.x&&y>=a.y&&x<a.x+a.w&&y<a.y+a.h;
  function add(sprite,props={}){
    const size=g.size(sprite);
    const item={sprite,x:0,y:0,z:0,w:size.w||tile,h:size.h||tile,vx:0,vy:0,
      flip:false,angle:0,layer:0,solid:false,gravity:0,visible:true,frameRate:8,...props};
    entities.push(item);
    return item;
  }
  function remove(item){
    const i=entities.indexOf(item);
    if(i>=0)entities.splice(i,1);
    if(item===follow)follow=null;
  }
  function map(rows,tiles={}){
    grid=rows;legend=tiles;blocks.length=0;
    rows.forEach((row,y)=>{
      for(let x=0;x<row.length;x++){
        const value=legend[row[x]];
        if(value?.solid)blocks.push({x:x*tile,y:y*tile,w:tile,h:tile,tile:row[x],solid:true});
      }
    });
  }
  const tileAt=(x,y)=>grid[Math.floor(y/tile)]?.[Math.floor(x/tile)];
  // Swept axis tests prevent a fast body tunnelling through thin walls.
  function move(body,dx,dy){
    lastHit.length=0;
    for(const axis of ['x','y']){
      const x=axis==='x',across=x?'y':'x',size=x?'w':'h',span=x?'h':'w';
      let amount=x?dx:dy,wall;
      if(!amount)continue;
      for(const list of [blocks,entities])for(const other of list){
        if(other===body||!other.solid||other[across]>=body[across]+body[span]||body[across]>=other[across]+other[span])continue;
        const gap=amount>0?other[axis]-body[axis]-body[size]:other[axis]+other[size]-body[axis];
        if(amount>0?gap>=0&&gap<=amount:gap<=0&&gap>=amount){amount=gap;wall=other;}
      }
      body[axis]+=amount;
      if(wall){
        lastHit.push(wall);
        body[x?'vx':'vy']=0;
        if(!x&&dy>0)body.grounded=true;
      }
    }
    return lastHit.slice();
  }
  function focus(item){
    follow=item;
    if(!item)return;
    const mid=unproject(g.w*.5,g.h*.5);
    view.x+=item.x+item.w*.5-mid.x;view.y+=item.y+item.h*.5-mid.y;
  }
  function step(dt){
    time+=dt;
    for(const item of entities){
      if(item.frozen)continue;
      item.animate?.(item,time,dt);
      if(item.gravity)item.vy+=item.gravity*dt;
      if(item.vy)item.grounded=false;
      if(item.vx||item.vy)move(item,item.vx*dt,item.vy*dt);
    }
    if(follow)focus(follow);
  }
  function drawTiles(){
    if(!grid.length)return;
    const bound=tile*view.zoom;
    for(let y=0;y<grid.length;y++){
      for(let x=0;x<grid[y].length;x++){
        const raw=legend[grid[y][x]];
        if(raw==null)continue;
        const p=project(x*tile,y*tile);
        if(p.x<-bound||p.x>g.w+bound||p.y<-bound||p.y>g.h+bound)continue;
        const value=typeof raw==='object'?raw:{color:raw};
        if(value.color!=null){
          ctx.fillStyle=typeof value.color==='number'?g.colors[value.color]:value.color;
          if(iso){
            ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p.x+bound,p.y+bound*.5);
            ctx.lineTo(p.x,p.y+bound);ctx.lineTo(p.x-bound,p.y+bound*.5);ctx.closePath();ctx.fill();
          }else ctx.fillRect(Math.floor(p.x),Math.floor(p.y),Math.ceil(bound),Math.ceil(bound));
        }
        if(value.sprite){
          const size=g.size(value.sprite);
          g.sprite(value.sprite,p.x-(iso?bound*.5:0),p.y,bound/(size.w||tile));
        }
      }
    }
  }
  function draw(){
    drawTiles();
    const visible=entities.filter(e=>e.visible!==false);
    const order=e=>iso?e.x+e.y:e.y+e.h;
    visible.sort((a,b)=>a.layer-b.layer||(depth||iso?order(a)-order(b):0));
    for(const body of visible){
      const origin=project(body.x+body.w*.5,body.y+body.h);
      const scale=view.zoom,half=body.w*.5*scale,h=body.h*scale;
      const it=body.frames?.length?body.frames[Math.floor(time*body.frameRate)%body.frames.length]:body.sprite;
      ctx.save();
      ctx.translate(Math.round(origin.x),Math.round(origin.y));
      if(depth&&body.shadow!==false){
        ctx.fillStyle='rgba(0,0,0,.23)';ctx.beginPath();
        ctx.ellipse(0,0,half,Math.max(1,h*.13),0,0,Math.PI*2);ctx.fill();
      }
      ctx.translate(0,-h/2-body.z*scale);
      if(body.angle)ctx.rotate(body.angle);
      if(body.flip)ctx.scale(-1,1);
      ctx.globalAlpha=Math.min(1,Math.max(0,body.opacity??1));
      if(body.draw)body.draw(ctx,body,half*2,h,time);
      else if(it){
        const s=g.size(it);
        if(s.w&&s.h){
          ctx.scale(half*2/s.w,h/s.h);
          g.sprite(it,-Math.floor(s.w/2),-Math.floor(s.h/2),1);
        }
      }else{
        ctx.fillStyle=body.color||g.colors[2];ctx.fillRect(-half,-h/2,half*2,h);
      }
      ctx.restore();
    }
    if(visible.length||grid.length)onRender();
  }
  return {entities,view,mode,add,remove,map,tileAt,move,step,draw,focus,touch,inside,project,unproject,
    get time(){return time;}};
}
function world3d(g,options={},sprites={},onRender=()=>{}){
  const {min,max,abs,sin,cos,sqrt,floor,ceil,PI,hypot}=Math;
  const clamp=(x,a,b)=>min(b,max(a,x));
  const scale=min(1,sqrt(262144/(g.w*g.h))),W=max(1,Math.round(g.w*scale)),H=max(1,Math.round(g.h*scale));
  const buffer=new OffscreenCanvas(W,H),ctx=buffer.getContext('2d',{alpha:false});
  const frame=ctx.createImageData(W,H),rgba=frame.data;
  const zbuf=new Float32Array(W*H),ids=new Uint32Array(W*H);
  const objects=[],lights=[],models=new Map(),textures=new Map(),palette=new Map();
  const up=[0,1,0],near=.06,far=clamp(options.far||90,8,2000);
  const unit=v=>{const d=hypot(...v)||1;return v.map(x=>x/d);};
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  function rgb(value){
    if(typeof value==='number')value=g.colors[value];
    if(Array.isArray(value))return value;
    if(palette.has(value))return palette.get(value);
    let hex=String(value||'#ffffff').replace('#','');
    if(hex.length===3)hex=hex.split('').map(x=>x+x).join('');
    const n=parseInt(hex,16),color=Number.isFinite(n)?[(n>>16)&255,(n>>8)&255,n&255]:[255,255,255];
    palette.set(value,color);return color;
  }
  function texture(name,rows,colors=g.colors){
    if(!Array.isArray(rows)||!rows[0]?.length||rows.length>128||rows[0].length>128)throw Error('Texture must have 1–128 rows and columns.');
    const pixels=[];
    for(const row of rows){
      if(row.length!==rows[0].length)throw Error('Texture rows must have equal widths.');
      for(const code of row)pixels.push(code==='.'?null:rgb(colors[parseInt(code,36)]));
    }
    textures.set(name,{pixels,w:rows[0].length,h:rows.length});
  }
  texture('brick',['11111111','02220222','00020002','11111111','20222022','02000200'],['#a75d40','#653e35','#ca7755']);
  texture('stone',['11111111','20002000','00120002','00002010','11111111','00200020','02000120'],['#959ba4','#676f7d','#bbc5cc']);
  texture('metal',['21111112','10000001','10000001','10000001','10000001','21111112'],['#8394aa','#586679','#e1e9eb']);
  texture('wood',['11111111','00220000','00000022','00200000','11111111','20000000','00222000'],['#aa7042','#663b2b','#d09459']);
  texture('grass',['00010002','02000000','00020001','10010000','00200000','00000120','00120000','10000200'],['#739951','#628644','#92b969']);
  texture('checker',['01','10'],['#e0ddcb','#768399']);
  for(const [name,rows] of Object.entries(sprites))if(Array.isArray(rows)&&typeof rows[0]==='string')texture(name,rows);
  function model(name,mesh){
    const v=mesh.vertices,f=mesh.faces;
    if(!Array.isArray(v)||v.length<3||v.length>8192||!Array.isArray(f)||!f.length||f.length>12000||
       v.some(a=>!Array.isArray(a)||a.length<3||!a.slice(0,5).every(Number.isFinite))||
       f.some(a=>!Array.isArray(a)||a.length<3||!a.slice(0,3).every(i=>Number.isInteger(i)&&i>=0&&i<v.length)))
      throw Error('A model needs finite XYZ vertices and indexed triangle faces.');
    models.set(name,{vertices:v.map(([x,y,z,u=x+.5,t=1-y])=>[x,y,z,u,t]),faces:f,texture:mesh.texture,color:mesh.color});
  }
  function quads(name,quads){
    const vertices=[],faces=[];
    for(const points of quads){
      const k=vertices.length;
      points.forEach((point,i)=>vertices.push([...point,i===1||i===2?1:0,i<2?1:0]));
      faces.push([k,k+1,k+2],[k,k+2,k+3]);
    }
    model(name,{vertices,faces});
  }
  const A=[-.5,0,-.5],B=[.5,0,-.5],C=[.5,0,.5],D=[-.5,0,.5];
  const [E,F,G,I]=[A,B,C,D].map(([x,y,z])=>[x,1,z]);
  quads('box',[[A,B,F,E],[C,D,I,G],[D,A,E,I],[B,C,G,F],[E,F,G,I],[D,C,B,A]]);
  quads('plane',[[A,B,C,D]]);
  quads('billboard',[[[-.5,0,0],[.5,0,0],[.5,1,0],[-.5,1,0]]]);
  model('shadowDisc',{
    vertices:[[0,0,0],...Array.from({length:12},(_,i)=>[cos(i*PI/6)*.5,0,sin(i*PI/6)*.5])],
    faces:Array.from({length:12},(_,i)=>[0,i+1,(i+1)%12+1])
  });
  function lathe(name,rings,steps=10){
    const vertices=[],faces=[];
    for(let j=0;j<rings.length;j++)for(let i=0;i<=steps;i++){
      const [y,r]=rings[j],a=i/steps*PI*2;
      const k=vertices.length;
      vertices.push([r*cos(a),y,r*sin(a),i/steps,1-y]);
      if(i&&j)faces.push([k-steps-2,k-steps-1,k],[k-steps-2,k,k-1]);
    }
    model(name,{vertices,faces});
  }
  lathe('cylinder',[[0,0],[0,.5],[1,.5],[1,0]],12);
  lathe('cone',[[0,0],[0,.5],[1,0]],9);
  lathe('rock',[[0,0],[0,.38],[.38,.5],[.8,.4],[1,.24],[1,0]],7);
  lathe('sphere',Array.from({length:9},(_,j)=>[(1-cos(j*PI/8))/2,sin(j*PI/8)/2]),12);
  const ground=options.ground===false?null:options.ground||'#608157';
  const groundY=Number.isFinite(options.floor)?options.floor:0;
  const sky=rgb(options.sky||'#75b4dc'),horizon=rgb(options.horizon||'#d5e3de');
  const sun=unit(options.sun||[-.42,.86,-.31]),ambient=options.ambient??.45;
  const locked=g.camera!=='auto'?g.camera:null;
  const camera={mode:locked||options.camera||'third',eye:[5,4,-8],target:[0,1,0],fov:options.fov||60,distance:7,pitch:0};
  let time=0,tracking=null,forward,right,vertical,lens,count,drawn=[];
  function lookAt(eye,target){
    camera.eye=[...eye];camera.target=[...target];tracking=null;
    if(!locked)camera.mode='fixed';
    return camera;
  }
  function follow(item,mode='third',distance=7){
    camera.mode=locked||mode;camera.distance=max(.1,distance);
    if(camera.mode==='fixed'){
      tracking=null;camera.target=[item.x,item.y+item.h*.5,item.z];
    }else tracking=item;
    return camera;
  }
  function updateCamera(){
    if(!tracking&&(locked==='first'||locked==='third'))tracking=objects.find(b=>b.dynamic)||objects.find(b=>b.kind==='hero');
    if(tracking){
      const {x,y,z,h,ry}=tracking,a=sin(ry),b=cos(ry),d=camera.distance;
      const head=y+h*.82;
      if(camera.mode==='first'){
        camera.eye=[x,head,z];camera.target=[x+a,head+Math.tan(clamp(camera.pitch,-1.4,1.4)),z+b];
      }else{
        camera.eye=[x-a*d,head+d*(.43+camera.pitch),z-b*d];
        camera.target=[x+a*d*.32,y+h*.48,z+b*d*.32];
      }
    }
    forward=unit(sub(camera.target,camera.eye));
    right=unit(cross(abs(forward[1])>.999?[0,0,-1]:up,forward));
    vertical=cross(forward,right);
    lens=H*.5/Math.tan(clamp(camera.fov,20,125)*PI/360);
  }
  function view(vertex){
    const p=sub(vertex,camera.eye);
    return [dot(p,right),dot(p,vertical),dot(p,forward),vertex[3],vertex[4]];
  }
  const project=v=>{
    const iz=1/v[2];
    return [W*.5+lens*v[0]*iz,H*.5-lens*v[1]*iz,iz,v[3]*iz,v[4]*iz];
  };
  function screen(x,y,z){
    const v=view([x,y,z]),p=project(v);
    return {x:p[0]*g.w/W,y:p[1]*g.h/H,depth:v[2],visible:v[2]>=near&&v[2]<=far&&p[0]>=0&&p[1]>=0&&p[0]<W&&p[1]<H};
  }
  function pick(x,y){
    if(x<0||y<0||x>=g.w||y>=g.h)return null;
    return drawn[ids[floor(y*H/g.h)*W+floor(x*W/g.w)]-1]||null;
  }
  function light(props={}){
    const item={x:0,y:5,z:0,intensity:1,color:'#ffffff',...props};
    lights.push(item);return item;
  }
  // Clip in camera space before projection. Interpolate 1/z and u/z, v/z
  // across each triangle so crossing geometry and foreshortening stay correct.
  function clip(vertices){
    const out=[];
    let a=vertices.at(-1);
    for(const b of vertices){
      if((a[2]>=near)!==(b[2]>=near)){
        const t=(near-a[2])/(b[2]-a[2]);
        out.push(a.map((x,i)=>x+(b[i]-x)*t));
      }
      if(b[2]>=near)out.push(b);
      a=b;
    }
    return out;
  }
  function raster(a,b,c,base,tex,shade,owner,repeat,cutout){
    const left=max(0,floor(min(a[0],b[0],c[0]))),right=min(W-1,ceil(max(a[0],b[0],c[0])));
    const top=max(0,floor(min(a[1],b[1],c[1]))),bottom=min(H-1,ceil(max(a[1],b[1],c[1])));
    if(left>right||top>bottom)return;
    const ax=b[1]-c[1],ay=c[0]-b[0],bx=c[1]-a[1],by=a[0]-c[0];
    const area=ax*(a[0]-c[0])+ay*(a[1]-c[1]);
    if(abs(area)<.0001)return;
    const du=ax/area,dv=bx/area;
    for(let y=top;y<=bottom;y++){
      let u=(ax*(left+.5-c[0])+ay*(y+.5-c[1]))/area;
      let v=(bx*(left+.5-c[0])+by*(y+.5-c[1]))/area;
      for(let i=y*W+left,end=y*W+right;i<=end;i++,u+=du,v+=dv){
        const w=1-u-v;
        if(u<-.00001||v<-.00001||w<-.00001)continue;
        const z=u*a[2]+v*b[2]+w*c[2];
        if(z<=zbuf[i]||z<1/far)continue;
        if(owner<0){
          if(zbuf[i]&&1/zbuf[i]-1/z<.35){
            const p=i*4;rgba[p]*=.66;rgba[p+1]*=.7;rgba[p+2]*=.76;
          }
          continue;
        }
        let color=base;
        if(tex){
          const x=floor((u*a[3]+v*b[3]+w*c[3])*repeat*tex.w/z);
          const y=floor((u*a[4]+v*b[4]+w*c[4])*repeat*tex.h/z);
          const cell=tex.pixels[((y%tex.h+tex.h)%tex.h)*tex.w+(x%tex.w+tex.w)%tex.w];
          if(!cell&&cutout)continue;
          if(cell)color=cell;
        }
        const fog=clamp((1/z-far*.35)/(far*.65),0,1),clear=1-fog,k=i*4;
        rgba[k]=color[0]*shade[0]*clear+horizon[0]*fog;
        rgba[k+1]=color[1]*shade[1]*clear+horizon[1]*fog;
        rgba[k+2]=color[2]*shade[2]*clear+horizon[2]*fog;
        rgba[k+3]=255;zbuf[i]=z;ids[i]=owner;
        if(owner)count++;
      }
    }
  }
  // Part-local rotation and independent body rotation allow articulated props.
  function transform(body){
    const {x,y,z,w,h,d,rx=0,ry=0,rz=0}=body;
    const ax=cos(rx),bx=sin(rx),ay=cos(ry),by=sin(ry),az=cos(rz),bz=sin(rz);
    return ([X,Y,Z,u,v])=>{
      const i=X*w*az-Y*h*bz,j=X*w*bz+Y*h*az;
      const k=j*bx+Z*d*ax;
      return [x+i*ay+k*by,y+j*ax-Z*d*bx,z+k*ay-i*by,u,v];
    };
  }
  function meshFor(kind,body,owner,placement){
    const mesh=models.get(kind);
    if(!mesh)throw Error('Unknown 3D model “'+kind+'”. Add it with world.model first.');
    const place=transform(body);
    const points=mesh.vertices.map(v=>placement?placement(place(v)):place(v));
    const cameraPoints=points.map(view),tex=textures.get(body.texture||mesh.texture);
    const base=rgb(body.color||mesh.color||g.colors[2]);
    // Evaluate small point lights around each model part. Coplanar triangles
    // must receive the same illumination, including large roads and floors.
    const center=lights.length?[0,1,2].map(n=>points.reduce((sum,p)=>sum+p[n],0)/points.length):null;
    const nearby=lights.map(l=>{
      const vector=sub([l.x,l.y,l.z],center);
      return {ray:unit(vector),level:l.intensity/(1+dot(vector,vector)*.1),color:rgb(l.color)};
    });
    for(const [i,j,k,tint] of mesh.faces){
      const a=cameraPoints[i],b=cameraPoints[j],c=cameraPoints[k];
      if(max(a[2],b[2],c[2])<near||min(a[2],b[2],c[2])>far)continue;
      const normal=unit(cross(sub(points[j],points[i]),sub(points[k],points[i])));
      const diffuse=kind==='billboard'?1:ambient+.62*abs(dot(normal,sun));
      const shade=[diffuse,diffuse,diffuse];
      for(const {ray,level,color} of nearby){
        const strength=level*abs(dot(normal,ray));
        for(let n=0;n<3;n++)shade[n]+=strength*color[n]/255;
      }
      const polygon=(min(a[2],b[2],c[2])<near?clip([a,b,c]):[a,b,c]).map(project);
      for(let n=2;n<polygon.length;n++)raster(polygon[0],polygon[n-1],polygon[n],tint==null?base:rgb(tint),
        tex,shade,owner,body.repeat||1,kind==='billboard');
    }
  }
  // Models below are original, normalized kit parts. Each uses the same
  // position, rotation, collision bounds and material hooks as a custom mesh.
  const sizes={tree:[1.8,3,1.8],house:[3,2.9,3],hero:[.8,1.8,.65],car:[1.7,1.1,3.2],
    ship:[2,.7,2.6],gate:[3,3,.5],coin:[.6,.6,.16],plane:[8,.01,8],billboard:[1,1,.04]};
  function add(kind,properties={}){
    const [w,h,d]=sizes[kind]||[1,1,1];
    const body={kind,w,h,d,x:0,y:0,z:0,rx:0,ry:0,rz:0,vx:0,vy:0,vz:0,
      dynamic:false,solid:false,visible:true,grounded:false,gravity:options.gravity??18,
      bounce:0,spin:0,mass:1,...properties};
    objects.push(body);return body;
  }
  function remove(body){
    const i=objects.indexOf(body);
    if(i>=0)objects.splice(i,1);
    if(tracking===body)tracking=null;
  }
  function illustrate(b,index){
    const p=transform(b);
    const part=(kind,x,y,z,w,h,d,color,texture,rx=0,ry=0,rz=0)=>
      meshFor(kind,{x,y,z,w,h,d,color,texture,rx,ry,rz},index,p);
    const accent=b.color||g.colors[2],ink='#253144';
    if(b.kind==='billboard'){
      meshFor('billboard',{...b,ry:Math.atan2(forward[0],forward[2])},index);return;
    }
    switch(b.kind){
      case 'tree':
        part('box',0,0,0,.16,.58,.16,'#845e36','wood');
        part('cone',0,.22,0,1,.5,1,b.color||'#326449');
        part('cone',0,.48,0,.8,.52,.8,b.color||'#579551');break;
      case 'house':
        part('box',0,0,0,.86,.62,.86,b.color||'#e3c18c',b.texture);
        part('cone',0,.6,0,1.35,.4,1.35,'#9d5444');
        part('box',0,0,-.445,.19,.39,.04,ink,'wood');
        for(const side of [-1,1])part('box',side*.26,.25,-.44,.17,.2,.04,'#ffe290');break;
      case 'hero':{
        const swing=sin(time*10)*min(.065,hypot(b.vx,b.vz)*.018);
        part('box',0,.36,0,.66,.37,.56,accent,b.texture);
        part('box',0,.73,0,.60,.25,.66,'#f0b079');
        part('box',0,.89,-.04,.66,.11,.72,ink);
        for(const side of [-1,1]){
          part('box',side*.18,0,side*swing,.24,.37,.5,ink,null,-side*swing);
          part('box',side*.42,.39,-side*swing,.16,.29,.38,accent,null,side*swing);
          part('box',side*.13,.81,.34,.07,.035,.04,ink);
        }break;
      }
      case 'ship':
        part('cone',0,.46,-.48,.52,1,.54,accent,b.texture,PI/2);
        part('box',0,.26,-.13,1,.16,.37,accent);part('box',0,.48,-.1,.24,.34,.33,ink);break;
      case 'car':
        part('box',0,.15,0,.9,.41,.99,accent,b.texture);
        part('box',0,.52,-.04,.78,.45,.51,'#304d67');
        part('box',0,.91,-.04,.8,.09,.48,accent);
        for(const side of [-1,1]){
          for(const end of [-1,1])part('box',side*.44,0,end*.30,.16,.43,.19,ink);
          part('box',side*.29,.30,-.5,.20,.15,.03,'#e04630');
          part('box',side*.29,.32,.5,.20,.16,.03,'#fff6af');
        }break;
      case 'gate':
        for(const side of [-1,1])part('box',side*.43,0,0,.14,.9,.7,accent,b.texture);
        part('box',0,.87,0,1,.13,1,accent,b.texture);break;
      case 'crate':meshFor('box',{...b,texture:b.texture||'wood'},index);break;
      case 'coin':part('cylinder',0,.5,-.5,1,1,1,b.color||'#ffcb38',b.texture,PI/2);break;
      default:meshFor(b.kind,b,index);
    }
  }
  const touch=(a,b)=>a!==b&&abs(a.x-b.x)<(a.w+b.w)*.5&&abs(a.z-b.z)<(a.d+b.d)*.5&&a.y+bias<b.y+b.h&&b.y+bias<a.y+a.h;
  const bias=1e-7;
  const axes=[['x','w','vx'],['z','d','vz'],['y','h','vy']];
  function integrate(b,dt){
    b.vy-=b.gravity*dt;
    b.grounded=false;
    for(const [axis,size,vel] of axes){
      const amount=b[vel]*dt;
      if(!amount)continue;
      b[axis]+=amount;
      for(const other of objects){
        if(!other.solid||!touch(b,other))continue;
        const pos=amount>0;
        b[axis]=axis==='y'?other.y+(pos?-b.h:other.h):other[axis]+(pos?-1:1)*(b[size]+other[size])*.5;
        if(axis==='y'&&!pos)b.grounded=true;
        const invA=1/max(.001,b.mass),invB=other.dynamic?1/max(.001,other.mass):0;
        const relative=b[vel]-other[vel];
        if(relative*amount>0){
          const impulse=relative*(1+max(b.bounce,other.bounce))/(invA+invB);
          b[vel]-=impulse*invA;other[vel]+=impulse*invB;
        }
      }
    }
    if((ground||Number.isFinite(options.floor))&&b.y<=groundY&&b.vy<=0){
      b.y=groundY;b.grounded=true;b.vy=abs(b.vy)>.2?-b.vy*b.bounce:0;
    }
  }
  function step(dt){
    const elapsed=clamp(dt,0,.1);time+=elapsed;
    const steps=max(1,ceil(elapsed*120));
    for(const b of objects){
      b.ry+=elapsed*b.spin;
      b.animate?.(b,time,elapsed);
    }
    for(let i=0;i<steps;i++)for(const b of objects)if(b.dynamic)integrate(b,elapsed/steps);
  }
  function draw(){
    updateCamera();count=0;
    ids.fill(0);zbuf.fill(0);
    for(let y=0;y<H;y++){
      const t=clamp(y/H*1.4,0,1);
      const r=sky[0]+(horizon[0]-sky[0])*t,b=sky[2]+(horizon[2]-sky[2])*t,green=sky[1]+(horizon[1]-sky[1])*t;
      for(let i=y*W*4,end=i+W*4;i<end;i+=4){
        rgba[i]=r;rgba[i+1]=green;rgba[i+2]=b;rgba[i+3]=255;
      }
    }
    if(ground)meshFor('plane',{x:floor(camera.eye[0]/10)*10,y:groundY-.002,z:floor(camera.eye[2]/10)*10,
      w:far*2,h:1,d:far*2,color:ground,texture:options.groundTexture,repeat:far},0);
    drawn=objects.slice();
    for(let i=0;i<drawn.length;i++){
      const b=drawn[i];
      if(!b.visible||(b===tracking&&camera.mode==='first'))continue;
      const dist=dot(sub([b.x,b.y+b.h*.5,b.z],camera.eye),forward),extent=max(b.w,b.h,b.d);
      if(dist+extent<near||dist-extent>far)continue;
      illustrate(b,i+1);
    }
    if(ground&&options.shadows!==false)for(const b of drawn){
      if(!b.visible||b.shadow===false||b.kind==='plane'||b.y>groundY+2.5||b.h<.25||b===tracking&&camera.mode==='first')continue;
      const depth=dot(sub([b.x,b.y,b.z],camera.eye),forward);
      if(depth<near||depth>far*.6)continue;
      const length=max(.1,b.h*.22);
      meshFor('shadowDisc',{x:b.x-sun[0]*length,y:groundY+.024,z:b.z-sun[2]*length,
        w:b.w*1.16,d:max(b.d,b.w*.46)*1.1,h:1,ry:b.ry},-1);
    }
    ctx.putImageData(frame,0,0);
    g.ctx.save();g.ctx.imageSmoothingEnabled=false;g.ctx.drawImage(buffer,0,0,g.w,g.h);g.ctx.restore();
    if(count>0)onRender(count);
  }
  updateCamera();
  return {add,remove,objects,model,texture,light,lights,camera,follow,lookAt,step,draw,screen,pick,touch,get time(){return time;}};
}

// The controller never evaluates game code on the UI thread. The worker owns a canvas
// and receives input events. It has no access to the studio, local files or a bridge.
function workerMain(boot,scene2d,world3d,displayFilter) {
  'use strict';
  let canvas, ctx, output, g, game, last, paints = 0, width, height, display, mapColors;
  let rules, main, pad, padCtx, padCustom, padKey, moment;
  const send = self.postMessage.bind(self);
  const held = new Set(), tapped = new Set();
  const drawnText=new Set();
  let stage=1,stageCount=1,flow=false,played=false,result=null,probing=false;
  function finish(won,summary){
    if(!flow||result)return;
    // An earned win always needs input. A live timer or enemy can beat an idle player.
    if(!played&&(won||probing||paints<3))throw Error('A stage ended before the player made a move.');
    const text=typeof summary==='string'?summary.replace(/\s+/g,' ').trim().slice(0,100):'';
    result={stage,won,summary:text};moment=won?'win':'loss';
  }
  let rendered3d=false,renderedDepth=false;
  function observeText(c){
    for(const key of ['fillText','strokeText']){
      const draw=c[key].bind(c);
      c[key]=(value,...args)=>{
        if(paints<3&&drawnText.size<24&&typeof value==='string'&&value.trim())
          drawnText.add(value.trim().slice(0,160));
        return draw(value,...args);
      };
    }
  }
  const makePointer=()=>({x:0,y:0,inside:false,down:false,pressed:false});
  const pointer=makePointer(),touch=makePointer();
  function local(point,region,target,allowed=true){
    target.x=point.x-region.x;target.y=point.y-region.y;
    target.inside=allowed&&target.x>=0&&target.y>=0&&target.x<region.w&&target.y<region.h;
    const down=target.inside&&point.down;
    if(down&&!target.down)target.pressed=true;
    target.down=down;
  }
  function clearInput(){
    held.clear();tapped.clear();padKey='';
    Object.assign(pointer,makePointer());Object.assign(touch,makePointer());
  }
  // A built-in touch strip keeps keyboard games operable when the author
  // leaves the second view unused. Accessing pad.ctx hands it to the game.
  const buttons=['ArrowLeft','ArrowUp','ArrowDown','ArrowRight','Space','Enter'];
  function drawController(){
    const c=padCtx,w=pad.w,h=pad.h;
    c.fillStyle='#102239';c.fillRect(0,0,w,h);
    c.font='bold '+Math.round(h*.095)+'px monospace';c.textAlign='center';c.textBaseline='middle';
    c.fillStyle='#a8dbdf';c.fillText('TOUCH CONTROLS',w/2,h*.18);
    for(let i=0;i<buttons.length;i++){
      const x=(i%3)*w/3,y=h*(.31+.32*(i>=3));
      c.fillStyle=padKey===buttons[i]?'#ffca6e':'#2f5269';
      c.fillRect(x+4,y,w/3-8,h*.27);
      c.fillStyle=padKey===buttons[i]?'#14253c':'#f2f4dd';
      c.fillText(['LEFT','UP','DOWN','RIGHT','SPACE','ENTER'][i],x+w/6,y+h*.135);
    }
  }
  function pointInput(point){
    if(pad){
      local(point,pad,touch);
      if(!padCustom){
        const row=Math.floor((touch.y/pad.h-.31)/.32),col=Math.floor(touch.x*3/pad.w);
        const next=touch.down&&row>=0&&row<=1?buttons[row*3+col]:'';
        if(next&&next!==padKey)tapped.add(next);
        padKey=next;
      }
    }
    local(point,main,pointer,!touch.inside);
  }
  function compose(){
    if(!pad)return;
    if(!padCustom)drawController();
    output.fillStyle='#080a10';output.fillRect(0,0,width,height);
    output.drawImage(ctx.canvas,0,0);
    if(rules.layout==='inset'){
      output.fillStyle='#10182b';output.fillRect(pad.x-8,pad.y-8,pad.w+16,pad.h+16);
      output.strokeStyle='#5d7997';output.lineWidth=2;
      output.strokeRect(pad.x-6,pad.y-6,pad.w+12,pad.h+12);
    }
    output.drawImage(padCtx.canvas,pad.x,pad.y);
  }
  function reset(number=1) {
    stage=Math.min(stageCount,Math.max(1,number));played=false;result=null;
    rendered3d=renderedDepth=false;
    clearInput();padCustom=false;
    ctx.reset(); ctx.imageSmoothingEnabled = false;
    if(padCtx){padCtx.reset();padCtx.imageSmoothingEnabled=false;}
    game = boot(g);
    if (typeof game !== 'function') throw new Error('The game is missing its frame function.');
    last = 0;
  }
  self.onmessage = ({ data }) => {
    const m = data;
    if (m.init) {
      canvas = m.canvas;
      width = canvas.width; height = canvas.height; display=m.init.display; mapColors=displayFilter(m.init);
      rules=m.init.displayRules;
      flow=m.init.gameFlowVersion===1;
      if(flow)stageCount=m.init.stages.length;
      main=rules?.main||{x:0,y:0,w:width,h:height};pad=rules?.pad;
      output=canvas.getContext('2d',{alpha:false,willReadFrequently:!!(m.init.fixed||rules?.channelBits<8)});
      output.imageSmoothingEnabled=false;
      ctx=pad?new OffscreenCanvas(main.w,main.h).getContext('2d',{alpha:false}):output;
      if(pad)padCtx=new OffscreenCanvas(pad.w,pad.h).getContext('2d',{alpha:false});
      observeText(ctx);
      if(padCtx)observeText(padCtx);
      const { theme, sprites, tuning, seed } = m.init;
      const images=new Map();
      for(const [name,shape] of Object.entries(sprites)){
        if(!Array.isArray(shape)||!shape[0]?.length||shape[0].length>64||shape.length>64)continue;
        const image=new OffscreenCanvas(shape[0].length,shape.length),paint=image.getContext('2d');
        for(let y=0;y<shape.length;y++)for(let x=0;x<shape[y].length;x++){
          const code=shape[y][x];
          if(code==='.')continue;
          paint.fillStyle=theme[Number(code)%theme.length];paint.fillRect(x,y,1,1);
        }
        images.set(name,image);
      }
      function sprite(c,name,x,y,size=1){
        const image=images.get(name);
        if(!image||size<=0)return;
        c.drawImage(image,Math.round(x),Math.round(y),image.width*size,image.height*size);
      }
      g = {
        ctx, w:main.w, h:main.h, colors:theme, tuning:Object.freeze(tuning), seed, pointer,
        format:m.init.format||'2d',camera:m.init.camera||'auto',
        get stage(){return stage},get stageCount(){return stageCount},
        complete:summary=>finish(true,summary),fail:reason=>finish(false,reason),
        size:name=>({w:images.get(name)?.width||0,h:images.get(name)?.height||0}),
        scene2d:options=>scene2d(g,options,()=>{renderedDepth=true;}),
        world3d:options=>{
          if(!world3d)throw Error('Use a 3D project to draw a 3D world.');
          return world3d(g,options,sprites,()=>{rendered3d=true;});
        },
        held: code => held.has(code)||padKey===code, pressed: code => tapped.has(code),
        sound: cue => {
          if(cue==='win')moment='win';
          if(!probing&&typeof cue==='string'&&cue.length<=10)send({cue});
        },
        highlight: () => { moment ||= 'event'; },
        sprite:(...args)=>sprite(ctx,...args),
        pad:pad?Object.freeze({
          w:pad.w,h:pad.h,pointer:touch,
          get ctx(){padCustom=true;return padCtx;},
          sprite:(...args)=>{padCustom=true;sprite(padCtx,...args);}
        }):null
      };
      for(const key of ['format','camera'])Object.defineProperty(g,key,{writable:false,configurable:false});
      // Exercise every later stage in the same sandbox. No diagnostic input,
      // sound or probe frame can advance the actual player's game.
      if(flow&&stageCount>1){
        probing=true;
        for(let i=2;i<=stageCount;i++){
          reset(i);
          for(let frame=1;frame<=3;frame++)drawFrame({frame:frame*1000/60});
          paints=0;drawnText.clear();
        }
        probing=false;
      }
      reset();
    } else if (m.reset) reset(m.stage);
    else if (m.blur) clearInput();
    else if (m.key) {
      if (m.down) { played=true;if (!held.has(m.key)) tapped.add(m.key); held.add(m.key); }
      else held.delete(m.key);
    } else if (m.pointer) {if(m.pointer.down)played=true;pointInput(m.pointer);}
    else if (m.frame != null && game)drawFrame(m);
  };
  function drawFrame(m){
      const dt = last ? Math.max(0,Math.min(.05,(m.frame-last)/1000)) : 1/60;
      last = m.frame;
      moment='';
      ctx.save();padCtx?.save();
      game(dt*g.tuning.speed);
      ctx.restore();padCtx?.restore();
      if(canvas.width!==width || canvas.height!==height || g.w!==main.w || g.h!==main.h ||
         ctx.canvas.width!==main.w || ctx.canvas.height!==main.h ||
         (pad&&(padCtx.canvas.width!==pad.w||padCtx.canvas.height!==pad.h)))
        throw new Error('The game changed its locked display dimensions.');
      compose();
      if(!rules&&display==='Nintendo 3DS'){
        ctx.save();ctx.resetTransform();ctx.fillStyle='#080a10';
        ctx.fillRect(0,240,40,240);ctx.fillRect(360,240,40,240);ctx.restore();
      }
      tapped.clear(); pointer.pressed=touch.pressed=false;
      mapColors(output);
      paints++;
      if (paints === 3) {
        if(g.format==='3d'&&!rendered3d)throw Error('The 3D world did not draw any visible models. Check the camera and call world.draw().');
        if(g.format==='depth'&&!renderedDepth)throw Error('The depth scene did not draw its tiles or sprites. Use scene.draw().');
        const frame = new Uint32Array(ctx.getImageData(0,0,g.w,g.h).data.buffer);
        if (!frame.some(x => x !== frame[0])) throw new Error('The first screen is blank.');
      }
      if(probing)return;
      // Copy the exact composed event frame before the next animation step.
      // The optional observer is enabled only by the studio's local viewer.
      if(m.capture&&moment){
        try{
          const copy=new OffscreenCanvas(width,height);
          copy.getContext('2d').drawImage(canvas,0,0);
          const bitmap=copy.transferToImageBitmap();
          send({painted:paints,bitmap,moment,result},[bitmap]);return;
        }catch{/* A missing shot must never stop play. */}
      }
      send({ painted:paints,result,...(paints===3?{drawnText:[...drawnText]}:{}) });
  }
}

function hostInit(source, settings, installIntro, showResult) {
  'use strict';
  const el = id => document.getElementById(id);
  const canvas = el('screen'), meta = document.documentElement.dataset;
  const rules=settings.displayRules;
  const viewport=el('viewport');
  const [paper,ink,accent]=settings.theme;
  for(const [key,value] of Object.entries({paper,ink,accent}))viewport.style.setProperty('--'+key,value);
  viewport.classList.toggle('pixel',rules?.scaling!=='smooth');
  meta.playHeight=String((rules?.main.h||settings.height)/settings.height);
  if(rules?.scaling==='smooth')canvas.style.imageRendering='auto';
  if(rules?.layout==='stacked'){
    const hinge=document.createElement('div');
    hinge.style.cssText='pointer-events:none;position:absolute;top:calc(50% - 1px);width:var(--seam);height:2px;background:#0b1324;box-shadow:0 1px #67738a80';
    viewport.insertBefore(hinge,el('menu'));
  }
  const scale = () => {
    const space = el('stage');
    const zoom=Math.min(space.clientWidth/settings.width,space.clientHeight/settings.height);
    viewport.style.width=Math.max(1,settings.width*zoom)+'px';
    viewport.style.height=Math.max(1,settings.height*zoom)+'px';
    viewport.style.setProperty('--seam',viewport.style.width);
  };
  canvas.width = settings.width; canvas.height = settings.height;
  new ResizeObserver(scale).observe(el('stage')); scale();
  let worker, soundOn = true, pause = false, busy = false, stamp = 0, audio, lastSound = 0, watchdog;
  let opening, started=false, highlights=0, volume=.85;
  const samples=new Map();
  const flow=settings.gameFlowVersion===1,features=flow?settings.features||{}:{};
  const stages=flow?settings.stages:[];
  let level=1;
  meta.withTitle=String(features.title!==false);
  meta.withGuide=String(features.guide!==false);
  meta.stageCount=String(stages.length||1);
  function startStage(number){
    level=number;meta.stage=String(level);
    started=true;opening=null;pause=false;meta.playState='playing';
    el('stageInfo').textContent=stages.length?level+' / '+stages.length+' · '+stages[level-1].name+' — '+stages[level-1].goal:'';
    el('stageInfo').hidden=!stages.length;
    worker.postMessage({reset:true,stage:level});
    el('options').hidden=false;el('menu').hidden=true;canvas.focus();unlock();
  }
  function finishStage(result){
    if(!started||!flow||opening||result.stage!==level)return;
    started=false;pause=false;el('menu').hidden=true;el('options').hidden=true;
    worker.postMessage({blur:true});
    opening=showResult(viewport,settings,result,action=>{
      opening=null;
      if(action==='title')return titleScreen();
      startStage(action==='retry'?level:action==='next'?level+1:1);
    });
  }
  function titleScreen() {
    if(started||opening)return;
    el('options').hidden=true;
    if(features.title===false&&features.guide===false)return startStage(1);
    opening=installIntro(viewport,settings,()=>startStage(1));
  }
  function fail(reason) {
    clearInterval(watchdog);opening?.dismiss();opening=null;
    worker?.terminate(); worker = null;
    URL.revokeObjectURL(url);
    meta.gameState = 'error'; meta.error = reason;
    el('message').textContent = reason; el('message').hidden = false;
    el('heading').textContent='Game stopped';el('pause').hidden=true;
    el('home').hidden=true;el('menu').hidden=false;el('options').hidden=true;
    meta.playState='error';el('restart').focus();
  }
  function unlock() {
    if (!soundOn || !window.AudioContext) return;
    try {
      if(!audio){
        audio=new AudioContext();
        for(const [key,cue] of Object.entries(settings.sounds||{})){
          const sample=cue?.pcm;
          if(typeof sample!=='string'||sample.length>3000000||!sample.startsWith('data:audio/wav;base64,'))continue;
          try{
            const bytes=Uint8Array.from(atob(sample.slice(sample.indexOf(',')+1)),c=>c.charCodeAt(0));
            samples.set(key,audio.decodeAudioData(bytes.buffer).catch(()=>null));
          }catch{/* An invalid optional sample leaves the synthesizer available. */}
        }
      }
      if (audio.state === 'suspended')audio.resume().catch(()=>{});
    } catch {}
  }
  async function play(cue) {
    if (!soundOn || !audio || !started || pause || !Object.hasOwn(settings.sounds,cue) || performance.now()-lastSound < 35) return;
    lastSound = performance.now();
    const { start, end, duration, wave, gain } = settings.sounds[cue];
    const sample=await samples.get(cue);
    if(!soundOn||pause||!started||!volume)return;
    if(sample){
      const source=audio.createBufferSource(),level=audio.createGain();
      source.buffer=sample;
      level.gain.value=volume*settings.tuning.volume*.6;
      source.connect(level);level.connect(audio.destination);source.start();return;
    }
    if(![start,end,duration,gain].every(Number.isFinite))return;
    const v = audio.createOscillator(), amp = audio.createGain(), t = audio.currentTime;
    v.type = wave;
    v.frequency.setValueAtTime(start,t);
    v.frequency.exponentialRampToValueAtTime(end,t+duration);
    amp.gain.setValueAtTime(.00001,t);
    amp.gain.exponentialRampToValueAtTime(Math.max(.00001,gain*settings.tuning.volume*volume),t+.008);
    amp.gain.exponentialRampToValueAtTime(.00001,t+duration);
    v.connect(amp); amp.connect(audio.destination); v.start(t); v.stop(t+duration+.005);
  }
  function step(t) {
    if (worker && !pause && !busy && !opening) {
      busy = true; stamp = performance.now();
      worker.postMessage({frame:t,capture:started&&meta.captureMoment==='1'});
    }
  }
  // A hidden window can receive as few as one animation frame per second.
  // Let the local tester request a frame while preserving the worker guard.
  window.addEventListener('bitbloom-test-frame',()=>step(performance.now()));
  function frame(t) {
    if (!worker) return;
    step(t);
    requestAnimationFrame(frame);
  }
  function setPause(value) {
    if(!worker||!started||meta.gameState==='error')return;
    pause=value;el('menu').hidden=!pause;el('options').hidden=pause;
    el('heading').textContent='Paused';
    el('pause').textContent='Resume';
    meta.playState=pause?'paused':opening?'title':'playing';
    if (pause){
      worker.postMessage({blur:true});el('pause').focus();
      audio?.suspend().catch(()=>{});
    }else{
      if(started)unlock();
      stamp = performance.now(); canvas.focus();
    }
  }
  document.title = settings.title;
  el('title').textContent = settings.title;
  el('controls').textContent = settings.controls;
  el('objective').textContent = settings.objective;
  // Pause already shows the objective and controls. Returning to the opening
  // resets progress, so only offer it explicitly as a return to the title.
  el('home').hidden=features.title===false;
  if(stages.length>1)el('restart').textContent='Retry stage';
  if(settings.firstMove&&features.guide!==false)el('hint').textContent=settings.firstMove;
  const people=features.credits===false?[]:settings.credits||[];
  if(people.length||settings.assetCredits?.length){
    const notes=document.createElement('details'),label=document.createElement('summary');
    notes.id='credits';label.textContent='Credits';notes.appendChild(label);
    for(const item of [...people,...(settings.assetCredits||[])]){
      const row=document.createElement('p');
      row.textContent=[item.name,item.role,item.author,item.license,item.url].filter(Boolean).join(' · ');
      notes.appendChild(row);
    }
    el('panel').appendChild(notes);
  }
  el('restart').onclick = () => {
    if (!worker) return window.location.reload();
    if(!started)return;
    setPause(false);startStage(level);
  };
  el('mute').onclick = () => {
    soundOn=!soundOn;
    if(!soundOn)audio?.suspend().catch(()=>{});
    el('mute').textContent=soundOn?'Sound on':'Muted';
    el('mute').setAttribute('aria-pressed',String(!soundOn));
  };
  el('volume').oninput=()=>{volume=Number(el('volume').value)/100;};
  el('options').onclick=()=>setPause(true);
  el('pause').onclick=()=>setPause(false);
  el('home').onclick=()=>{
    if(!worker||!started||features.title===false)return;
    setPause(false);started=false;titleScreen();
  };
  el('fullscreen').onclick=async()=>{
    try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}
    catch{el('fullscreen').textContent='Use F11';}
  };
  document.addEventListener('fullscreenchange',()=>{el('fullscreen').textContent=document.fullscreenElement?'Windowed':'Fullscreen';});
  const url = URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
  try {
    worker = new Worker(url);
    worker.onerror = event => { event.preventDefault();fail((event.message || 'Game stopped before the first frame.').slice(0,220)); };
    worker.onmessage = ({data:m}) => {
      if (m?.painted > 0) {
        busy = false;meta.frame=String(m.painted);
        if(m.drawnText)meta.drawnText=JSON.stringify(m.drawnText);
        if(m.bitmap){
          try{
            const still=el('captureMoment')||document.createElement('canvas');
            still.id='captureMoment';still.style.display='none';
            still.width=m.bitmap.width;still.height=m.bitmap.height;
            still.getContext('2d').drawImage(m.bitmap,0,0);
            if(!still.isConnected)document.body.appendChild(still);
            meta.highlight=String(++highlights);meta.highlightKind=m.moment;
            meta.captureMoment='0';
          }catch{/* Capture is optional. */}finally{m.bitmap.close();}
        }
        if(m.result){
          try{finishStage(m.result)}catch(e){fail(e.message)}
          return;
        }
        if (m.painted >= 3 && meta.gameState !== 'ready') {
          // Generated code can compose strings at runtime. Reject a second
          // start gate or a copied guide even when static checks missed it.
          if(settings.guideVersion===1){
            const words=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
            const lesson=[settings.objective,settings.firstMove,settings.controls].map(words);
            const duplicate=(m.drawnText||[]).map(words).some(line=>lesson.includes(line)||
              /^(?:press|hit|tap|click) (?:start|enter|space|any key|here) to (?:start|begin|play)$/.test(line));
            if(duplicate){fail('The game repeated the introduction. Begin with playable action and leave instructions on How to play.');return}
          }
          try{titleScreen()}catch(e){fail(e.message);return}
          meta.gameState = 'ready'; el('message').hidden = true;
          URL.revokeObjectURL(url);
        }
      } else if (typeof m?.cue === 'string') {
        play(m.cue).catch(()=>{});
      }
    };
    const off = canvas.transferControlToOffscreen();
    const {sounds,assetCredits,...runtime}=settings;
    worker.postMessage({ init:runtime, canvas:off },[off]);
    requestAnimationFrame(frame);
    // A blocked worker must never prevent the player from closing or restarting.
    // The hidden preflight has background throttling disabled and uses this too.
    watchdog=setInterval(()=>{ if (worker && busy && performance.now()-stamp>6000) fail('This game stopped responding.'); },500);
  } catch (e) { fail(String(e.message).slice(0,220)); }
  for (const type of ['keydown','keyup']) window.addEventListener(type, event => {
    if (!started||event.ctrlKey || event.metaKey || event.altKey || event.code === 'Tab'||event.code==='F11') return;
    if(event.code==='Escape'){
      if(type==='keydown'&&!event.repeat){event.preventDefault();setPause(!pause);}
      return;
    }
    if(pause||!worker||event.target?.tagName==='INPUT')return;
    if(event.target?.tagName==='BUTTON'&&['Enter','Space'].includes(event.code))return;
    if(event.repeat)return;
    if (type === 'keydown') unlock();
    if (['Space','ArrowUp','ArrowDown','ArrowRight','ArrowLeft'].includes(event.code)) event.preventDefault();
    if (!pause) worker?.postMessage({ key:event.code,down:type==='keydown' });
  });
  for (const type of ['pointermove','pointerdown','pointerup','pointercancel']) canvas.addEventListener(type,event=>{
    if(!started||pause||!worker)return;
    const rect = canvas.getBoundingClientRect();
    if (type === 'pointerdown') { unlock(); canvas.focus(); if(event.isTrusted)canvas.setPointerCapture(event.pointerId); }
    if (!pause) worker?.postMessage({ pointer:{ x:(event.clientX-rect.left)*settings.width/rect.width, y:(event.clientY-rect.top)*settings.height/rect.height, down:!!event.buttons } });
  });
  window.addEventListener('blur',()=>{
    worker?.postMessage({blur:true});
    if(flow&&started&&!pause&&document.visibilityState==='hidden')setPause(true);
  });
  document.addEventListener('visibilitychange',()=>{ stamp = performance.now(); });
}

function compile(game, settings) {
  if (typeof game !== 'string' || game.length < 120 || game.length > 150000) throw new Error('Game source is outside the supported size.');
  const rules=settings.displayRules;
  if(rules){
    if(rules.version!==1||rules.width!==settings.width||rules.height!==settings.height||rules.style!==settings.display||
       JSON.stringify(settings.fixed)!==JSON.stringify(rules.palette))throw new Error('The saved display settings no longer match the approved screen profile.');
    for(const rect of [rules.main,rules.pad].filter(Boolean)){
      if(![rect.x,rect.y,rect.w,rect.h].every(Number.isInteger)||rect.x<0||rect.y<0||rect.w<1||rect.h<1||
        rect.x+rect.w>settings.width||rect.y+rect.h>settings.height) throw new Error('A display surface lies outside the approved resolution.');
    }
  }
  // Only compile here. Game code must never execute in Node.
  const source = '"use strict";\n(' + workerMain.toString() + ')(function(g){\n' + game + '\n},' +
    scene2d.toString()+','+(settings.format==='3d'?world3d.toString():'null')+','+displayFilter.toString()+');';
  try { new vm.Script(source); } catch (e) { throw new Error('Game syntax check failed: ' + e.message.slice(0,160)); }
  if (/\b(?:eval|Function|importScripts|require|import|postMessage|fetch|XMLHttpRequest|WebSocket|location|document|window|self|navigator|Worker|SharedWorker|globalThis|indexedDB|caches|WebTransport|RTCPeerConnection|constructor|__proto__|process|setTimeout|setInterval|requestAnimationFrame)\s*(?:[.([=;]|$)/m.test(game))
    throw new Error('Generated code requested an unsupported browser or system API.');
  if(settings.gameFlowVersion===1){
    const requested=settings.features?.stages,count=stageCount(settings.features);
    // Drafts can recover a default, but an exported game must never rebuild
    // with a different number of challenges than its author requested.
    if(requested!=null&&typeof requested!=='boolean'&&requested!==count)
      throw Error('Choose a whole number of stages from 1 to 10.');
    if(!Array.isArray(settings.stages)||settings.stages.length!==count)
      throw Error('This game needs exactly '+count+(count===1?' stage.':' stages.'));
    if(settings.stages.some(t=>!t?.goal?.trim()||!t.name?.trim()||!t.change?.trim()))
      throw Error('Every challenge needs its own name, goal and playable change.');
    if(settings.features?.ending!==false&&!settings.ending?.trim())throw Error('Write an ending for the final challenge.');
    if(settings.features?.credits!==false&&!settings.credits?.length)throw Error('The team credits are missing.');
    validateGameFlow(game,count);
  }
  const required=[['title','title'],['objective','goal'],['controls','controls']];
  if(settings.guideVersion===1)required.push(['firstMove','first move']);
  for(const [key,label] of required){
    if(typeof settings[key]!=='string'||!settings[key].trim())throw Error('The game needs a '+label+' before it can launch.');
  }
  const json = value => JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
  const script = '(' + hostInit.toString().replace(/\r\n/g, '\n') + ')(' + json(source) + ',' + json(settings) + ',' + introSource().replace(/\r\n/g,'\n') + ',' + journeySource().replace(/\r\n/g,'\n') + ');';
  const hash = crypto.createHash('sha256').update(script).digest('base64');
  return [
    '<!doctype html><html lang="en" data-game-state="loading" data-intro-version="1"><head><meta charset="utf-8">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'; object-src \'none\'; connect-src \'none\'; img-src data:; script-src \'sha256-'+hash+'\'; worker-src blob:; style-src \'unsafe-inline\';">',
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>Cartridge</title>',
    `<style>
      *{box-sizing:border-box}[hidden]{display:none!important}
      html,body,#stage{margin:0;width:100%;height:100%;overflow:hidden;background:#08090b}
      #stage{display:grid;place-items:center}
      #viewport{position:relative;overflow:hidden;isolation:isolate;container-type:size;color:var(--ink);font:500 16px/1.35 system-ui,sans-serif}
      html[data-game-state=loading] #viewport{visibility:hidden}
      #screen{width:100%;height:100%;display:block;outline:none;touch-action:none;image-rendering:pixelated}
      #menu{position:absolute;inset:0;background:rgba(0,0,0,.50);display:flex;padding:4cqmin;overflow:auto}
      #panel{margin:auto;width:min(100%,510px);background:var(--paper);padding:clamp(12px,4cqmin,30px);border:2px solid var(--ink);border-radius:18px;box-shadow:0 8px 40px #0007;font-size:clamp(13px,3cqmin,18px);overflow-wrap:anywhere}
      #title{font-size:1.35em;font-weight:900;line-height:1.15;margin:.25em 0 .7em}
      #heading{font-size:.77em;font-weight:800;letter-spacing:.1em;text-transform:uppercase}
      #controls,#objective,#message{margin:.6em 0}
      #controls{padding-top:.55em;border-top:1px solid var(--ink);font-size:.92em}
      #credits{margin-top:.9em;font-size:.8em}#credits summary{cursor:pointer;font-weight:bold}
      .row{display:flex;gap:.55em;align-items:center;flex-wrap:wrap;margin-top:.7em}
      button{font:700 .9em/1.25 system-ui,sans-serif;padding:.55em .9em;cursor:pointer;color:var(--ink);background:var(--paper);border:1px solid var(--ink);border-radius:8px;flex:1 0 auto}
      button:hover,button:focus-visible,#pause{background:var(--ink);color:var(--paper)}
      button:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
      #options{position:absolute;top:2.2cqmin;right:2.2cqmin;width:clamp(30px,6cqmin,46px);aspect-ratio:1;padding:0;opacity:.42;border-radius:50%;font:bold clamp(13px,3cqmin,19px) system-ui}
      @media(hover:hover){#options{opacity:0}#viewport:hover #options{opacity:.45}}
      #viewport #options:hover,#viewport #options:focus-visible{opacity:1}
      label{display:flex;align-items:center;flex:1;gap:.55em;font-size:.85em}
      input{accent-color:var(--ink);width:100%;min-width:50px}
      .pixel #panel,.pixel button{border-radius:0;font-family:ui-monospace,monospace}
      .pixel #panel{box-shadow:5px 5px var(--accent)}
      @container (height < 345px){#panel{padding:10px}#title{font-size:1.12em;margin:.2em 0}#controls,#objective,.row{margin:.3em 0}button{padding:.35em .65em}}
    </style></head>`,
    `<body><main id="stage"><div id="viewport">
      <canvas id="screen" tabindex="0" aria-label="Game. Press Escape for controls and options."></canvas>
      <button id="options" aria-label="Pause and options" aria-keyshortcuts="Escape" title="Pause and options (Esc)">Ⅱ</button>
      <section id="menu" role="dialog" aria-label="Game menu" hidden><div id="panel">
        <div id="heading"></div><h1 id="title"></h1>
        <div id="message" role="alert" hidden></div><p id="stageInfo" hidden></p><p id="objective"></p><p id="hint"></p><p id="controls"></p>
        <div class="row"><button id="pause">Resume</button><button id="restart">Restart</button></div>
        <div class="row"><button id="mute" aria-pressed="false">Sound on</button><label>Volume<input type="range" id="volume" min="0" max="100" value="85"></label></div>
        <div class="row"><button id="home">Title screen</button><button id="fullscreen">Fullscreen</button></div>
      </div></section>
    </div></main><script>`+script+'</script></body></html>'
  ].join('\n');
}

function describeDisplay(settings){
  const rules=settings.displayRules;
  if(!rules)return [settings.display+' at '+settings.width+' × '+settings.height+' pixels.'];
  const {main,pad,cells,palette,channelBits}=rules;
  const lines=[
    '## Display','',
    'This release targets '+rules.market+' and uses the '+rules.style+' visual style. The saved frame measures '+rules.width+' × '+rules.height+' pixels.',
    'The main view uses g.ctx, g.w and g.h at '+main.w+' × '+main.h+' pixels. Its pointer uses coordinates local to that view.'
  ];
  if(pad)lines.push('The '+(rules.layout==='inset'?'controller inset':'lower touch display')+' measures '+pad.w+' × '+pad.h+' pixels and starts at ('+pad.x+', '+pad.y+'). Draw via g.pad.ctx, g.pad.w and g.pad.h. Read local input via g.pad.pointer. The player provides touch buttons when the game leaves that surface unused.');
  if(palette)lines.push('The renderer maps pixels to the saved palette of '+palette.join(', ')+'.');
  else lines.push('The renderer uses '+channelBits+' bits per red, green and blue channel.');
  if(cells)lines.push('Each aligned '+cells.w+' × '+cells.h+' cell retains up to '+cells.max+' colors.');
  lines.push('The display profile sets pixel and color constraints. It does not emulate console hardware, run ROMs or model the original hardware’s memory and timing. The game runs locally in a browser.');
  return lines;
}
function writeCartridge(dir, game, settings) {
  const html = compile(game, settings);
  fs.mkdirSync(dir, {recursive:true});
  const source = path.join(dir, 'build.cjs');
  if(path.resolve(source)!==path.resolve(__filename)){
    // The distributable builder contains the runtime inline. Rebuilds need
    // only stock Node, including outside the studio and its package folder.
    const inline=fs.readFileSync(__filename,'utf8').replace(/\/\/ EMBED RUNTIME[\s\S]*?\/\/ END RUNTIME/,
      ()=>'const introSource=()=>'+JSON.stringify(introSource())+';\nconst journeySource=()=>'+JSON.stringify(journeySource())+
        ';\nconst stageCount='+stageCount.toString()+';\n'+validateGameFlow.toString()+'\n'+displayFilter.toString()+'\n'+scene2d.toString()+'\n'+world3d.toString());
    fs.writeFileSync(source,inline);
  }
  fs.writeFileSync(path.join(dir,'game.js'),game);
  fs.writeFileSync(path.join(dir,'assets.json'),JSON.stringify(settings,null,2));
  fs.writeFileSync(path.join(dir,'README.md'), [
    '# '+settings.title,'','Open index.html in a modern desktop browser with Web Workers and OffscreenCanvas. All game assets are included.','',
    ...(settings.features?.title!==false?['Press Enter or click on the title screen to start.']:[]),
    ...(settings.features?.guide!==false?['Read the goal and controls, then choose Play. Enter or Space also advances each screen.']:[]),
    'Escape pauses the game. Review the controls, restart, switch sound on or off, or enter fullscreen.','',
    ...(settings.gameFlowVersion===1?[
      '## Playing through the game','',
      ...settings.stages.map((stage,i)=>(i+1)+'. '+stage.name+' — '+stage.goal),
      '',(settings.stages.length>1?'Choose Next stage after each win. Retry keeps you on the current stage. ':'')+
      'Choose Play again after the last result to start a new game.',''
    ]:[]),
    'Goal — '+settings.objective,...(settings.firstMove?['First move — '+settings.firstMove]:[]),'Controls — '+settings.controls,'',
    ...describeDisplay(settings),'',
    '## Game engine','',
    'Format — '+({'2d':'2D',depth:'2.5D', '3d':'3D'}[settings.format]||'2D')+'. Camera — '+(settings.camera||'auto')+'.',
    'The game provides g.sprite and g.size for variable-size pixel art, g.scene2d for tile maps, character movement and collisions, and g.sound for local game sounds.',
    ...(settings.format==='3d'?['The 3D game uses g.world3d with a software triangle renderer, perspective textures, depth testing, lights, camera controls, animated models and axis-aligned body collisions. The renderer can scale its internal surface to fit a CPU budget before display processing.']:[]),
    '','## Build',
    'Edit game.js (the game factory body) or assets.json, then run \x60node build.cjs\x60 with Node 22 or newer. No package installation or account is required. The output is index.html.','',
    '## Credits','',
    ...(settings.features?.credits===false?[]:(settings.credits||[]).map(person=>'- '+person.name+' · '+person.role)),
    'The studio’s included pixel motifs, original low-poly props and synthesized sound presets are released under CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/). Custom project content is separate. Review any generated assets before sharing.',
    ...(Array.isArray(settings.assetCredits)?settings.assetCredits.map(entry=>'- '+[entry.name,entry.author,entry.license,entry.url].filter(Boolean)
      .map(x=>String(x).replace(/[\r\n<>]/g,' ').slice(0,400)).join(' · ')):[])
  ].join('\n'));
  fs.writeFileSync(path.join(dir,'index.html'),html);
}

if (require.main === module) {
  const game = fs.readFileSync(path.join(__dirname,'game.js'),'utf8');
  const settings = JSON.parse(fs.readFileSync(path.join(__dirname,'assets.json'),'utf8'));
  fs.writeFileSync(path.join(__dirname,'index.html'),compile(game,settings));
}
module.exports = { compile, writeCartridge };
