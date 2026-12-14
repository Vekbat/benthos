import { lenses, lensNames, presetNames, type Preset, type Lens, type Viewpoint } from '../config';
import { slotFor } from '../view/inspection';
import { Soundscape } from '../audio/soundscape';
import { viewLink, type SharedView } from '../share';
import { TimeTape, type TapeActions } from './tape';
import { Specimen } from './specimen';
import { Legend } from './legend';
import { Atlas } from './atlas';
import { Instruments } from './instruments';
import { chronicle } from './chronicle';
import type { Report } from '../sim/expedition';
import { HZ, clamp } from '../sim/storage';
import type { World } from '../sim/world';
import type { Observatory } from '../view/observatory';
import './hud.css';
import './drawers.css';
import './tape.css';
import './instruments.css';

const speeds = [0.25,1,4,16] as const;
const views = { overview: 'Overview', 'mid-ridge':'Mid-ridge', 'closeup-rov':'ROV close-up' };
const byId = (name: string) => document.getElementById(name)!;
const items = (id: string) => byId(id).querySelectorAll<HTMLButtonElement>('button');
const pad = (n: number) => String(n).padStart(2,'0');
const pickers = ['lens','speed','camera','scenario'];
const controls = byId('hud');
const counter = byId('elapsed');
type Actions=Pick<TapeActions,'history'|'next'|'cancel'|'restored'> & {
  choose:(name:Preset)=>void;
  advance:()=>void;
  save:()=>void;
  proceed:()=>void;
  dismiss:(scrub:boolean)=>void;
};

export class Hud {
  paused: boolean;
  private readonly atlas: Atlas;
  private readonly specimen: Specimen;
  private readonly legend=new Legend();
  readonly sound=new Soundscape((on,error)=>{
    const toggle=byId('sound');
    toggle.setAttribute('aria-pressed',String(on));
    toggle.title=(on ? 'Mute sound' : 'Turn sound on')+' (M)';
    if (error) toast(error);
  });
  readonly tape: TimeTape;
  readonly instruments:Instruments;
  private drawer: '' | 'inspector' | 'cladogram' | 'timelines' | 'sandbox' | 'chronicle'='';
  private running=false;
  private get camera() { return this.view.camera; }
  private speedIndex = 1;
  private activeMenu = '';
  private touchSelection?: number;
  private lossTime?: number;
  private lastSecond = -1;
  private framing?: Viewpoint;
  get rate() { return speeds[this.speedIndex]; }
  get visible() { return !controls.hidden; }

  constructor(private world: World, private view: Observatory, private redraw: () => void, paused: boolean,
    private clock:Actions) {
    this.tape=new TimeTape({...clock,paused:()=>this.paused,redraw,error:message,tick:()=>this.sound.cue('tick'),prepare:()=>{
      if (this.drawer!=='timelines') this.close();
      this.pause(true);
    }});
    const camera=view.camera;
    this.specimen=new Specimen(world);
    this.atlas=new Atlas(world,id=>{
      view.highlight=view.highlight===id ? 0 : id;
      this.redraw();
    },id=>this.inspect(id));
    this.instruments=new Instruments(view,{history:clock.history,redraw,saved:clock.save,
      cue:(kind,pan)=>this.sound.cue(kind,pan),
      paused:()=>this.paused,pause:v=>this.pause(v),refresh:()=>this.refresh(),
      allowed:()=>this.visible && this.drawer==='sandbox' && !this.tape.busy && !this.tape.dragging});
    this.scenario();
    this.lens(view.lens);
    this.paused = paused;
    this.playback();
    this.refresh();
    byId('play').onclick = () => this.pause(!this.paused);
    byId('hide').onclick = () => this.chrome();
    byId('sound').onclick = () => this.sound.toggle();
    byId('copy-view').onclick=()=>void this.copyView();
    for (const key of pickers) {
      byId(key).onclick = () => this.menu(this.activeMenu === key ? '' : key);
    }
    for (const button of items('rates')) {
      button.onclick = () => this.speed(Number(button.dataset.speed));
    }
    for (const button of byId('views').querySelectorAll<HTMLButtonElement>('[data-view]')) {
      button.onclick = () => this.go(button.dataset.view as Viewpoint);
    }
    items('lenses').forEach((button,i)=>{
      button.onclick=()=>this.lens(lenses[i]);
    });
    for (const button of items('scenarios')) button.onclick=()=>{
      this.menu('');
      const preset=button.dataset.preset as Preset;
      if (this.world.preset!==preset) clock.choose(preset);
    };
    byId('sandbox-toggle').onclick=()=>{
      if (this.tape.busy || this.tape.dragging) return;
      if (this.drawer==='sandbox') { this.close(); return; }
      if (view.selected || camera.framing==='closeup-rov') camera.go('overview');
      view.release();
      this.instruments.select('inspect');
      this.show('sandbox');
    };
    byId('advance').onclick=clock.advance;
    byId('continue-away').onclick=clock.proceed;
    byId('scrub-away').onclick=()=>clock.dismiss(true);
    byId('dismiss-away').onclick=()=>clock.dismiss(false);
    byId('branches').onclick=()=>{
      if (this.drawer==='timelines') this.close();
      else {
        if (view.selected || camera.framing==='closeup-rov') camera.go('overview');
        view.release();
        this.show('timelines');
        this.tape.update(true);
      }
    };
    byId('atlas').onclick=()=>{
      if (this.drawer==='cladogram') this.close();
      else {
        if (view.selected || camera.framing==='closeup-rov') camera.go('overview');
        view.release();
        this.show('cladogram');
      }
    };
    byId('follow').onclick=()=>{
      if (view.following) view.following=false;
      else view.inspect(view.selected);
      this.syncFollow();
      this.redraw();
    };
    document.querySelectorAll<HTMLButtonElement>('.dismiss').forEach(button=>button.onclick=()=>this.close());
    window.addEventListener('pointerdown', e => {
      clearTimeout(this.touchSelection);
      if (this.activeMenu && !(e.target as Element).closest('.picker')) this.menu('');
    });
    window.addEventListener('focusin', e => {
      if (this.activeMenu && !byId(this.activeMenu).parentElement!.contains(e.target as Node)) this.menu('');
    });
    window.addEventListener('keydown', e => this.key(e));
    const resize=new ResizeObserver(()=>this.layout());
    resize.observe(byId('sandbox'));
    resize.observe(byId('chronicle'));
    camera.onTap = event => {
      if (!this.visible) { this.chrome(); return true; }
      if (this.drawer==='chronicle' || this.tape.busy || this.tape.dragging || controls.inert) return true;
      const id=this.view.pick(event);
      const select=()=>{
        if (id) this.inspect(id);
        else if (this.drawer) this.close();
      };
      // Resolve a stable ID now, before the animal moves. A second contact
      // cancels the delayed sheet so it cannot swallow a double-tap or pinch.
      if (event.pointerType==='touch' && id) this.touchSelection=window.setTimeout(select,340);
      else select();
      return false;
    };
    camera.onPan=()=>{ view.following=false; this.syncFollow(); };
    camera.onNavigate=()=>{ if (this.drawer!=='chronicle') this.close(); };
  }

  scenario() {
    const name=presetNames[this.world.preset];
    const button=byId('scenario');
    button.querySelector('span')!.textContent=name;
    button.setAttribute('aria-label','Choose scenario, '+name+' active');
    this.view.canvas.setAttribute('aria-label',name+'. Drag to orbit, scroll or pinch to zoom, drag with two fingers to pan. Tap a specimen to follow it.');
    for (const item of items('scenarios')) item.setAttribute('aria-pressed',String(item.dataset.preset===this.world.preset));
  }
  report(report:Report,running:boolean) {
    if (!this.visible) this.chrome();
    this.running=running;
    chronicle(this.world,report,this.clock.history().current.id,running);
    if (this.drawer!=='chronicle') this.show('chronicle');
    else this.layout();
  }
  elapsedHistory(tick:number) {
    this.show('timelines');
    return this.tape.elapsed(tick);
  }
  get reporting() { return this.drawer==='chronicle'; }
  get locked() { return controls.inert || this.reporting; }
  lock(value:boolean) { controls.inert=value; }

  private syncFollow() {
    byId('follow').setAttribute('aria-pressed',String(this.view.following));
  }

  link() {
    if (this.tape.busy || this.tape.dragging || this.instruments.busy)
      throw Error('Finish the current edit or seek before copying a link');
    const view=this.view;
    const panel=this.drawer==='sandbox' || this.drawer==='cladogram' || this.drawer==='timelines' ? this.drawer : undefined;
    return viewLink(location.href,this.world,{
      cam:this.camera.visibleFraming,frame:this.camera.frame,lens:view.lens,panel,
      exposure:view.migration.since??this.world.tick,changes:this.clock.history().current.changes,
      specimen:view.selected,following:view.following,clade:view.highlight,
    });
  }

  private async copyView() {
    let link:string;
    try { link=this.link(); }
    catch (error) { this.menu(''); toast((error as Error).message); return; }
    try {
      await navigator.clipboard.writeText(link);
      if (this.activeMenu==='camera') this.menu('');
      toast('Link copied');
    } catch {
      // A phone on an HTTP LAN, or a denied clipboard permission. Keep
      // the URL selectable without sending it through a share service.
      if (this.activeMenu!=='camera') return;
      const label=byId('manual-copy'),field=label.querySelector('input')!;
      label.hidden=false;
      field.value=link;
      field.focus();
      field.select();
      field.onclick=()=>field.select();
    }
  }

  restoreView(link:SharedView) {
    if (link.specimen && this.inspect(link.specimen,true)) {
      this.view.following=!!link.following;
      this.syncFollow();
    } else if (link.clade && this.world.clades[link.clade-1]?.population) {
      this.view.highlight=link.clade;
      this.show('cladogram');
      this.atlas.reveal(link.clade);
    } else if (link.panel) this.show(link.panel);
    this.camera.restoreFrame(link.frame);
    this.refresh();
  }

  inspect(id: number, instant=false) {
    if (!this.view.inspect(id,instant)) return false;
    if (!this.visible) this.chrome();
    this.show('inspector');
    this.syncFollow();
    return true;
  }

  lens(name: Lens) {
    this.view.lens=name;
    const index=lenses.indexOf(name), trigger=byId('lens');
    trigger.querySelector('span')!.textContent=lensNames[index];
    trigger.setAttribute('aria-label','ROV lenses, '+lensNames[index]+' active');
    items('lenses').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
    this.menu('');
    this.redraw();
  }

  private show(drawer: typeof this.drawer) {
    const previous=this.drawer;
    const keyboard=document.activeElement?.matches('button:focus-visible,summary:focus-visible');
    if (this.drawer==='sandbox' && drawer!=='sandbox') this.instruments.select('inspect');
    clearTimeout(this.touchSelection);
    this.drawer=drawer;
    byId('loss').hidden=true;
    controls.dataset.drawer=drawer;
    byId('inspector').hidden=drawer!=='inspector';
    byId('cladogram').hidden=drawer!=='cladogram';
    byId('timelines').hidden=drawer!=='timelines';
    byId('sandbox').hidden=drawer!=='sandbox';
    byId('sandbox-toggle').setAttribute('aria-expanded',String(drawer==='sandbox'));
    byId('chronicle').hidden=drawer!=='chronicle';
    for (const part of controls.querySelectorAll<HTMLElement>('.identity,.optics > :not(#sound),.tape'))
      part.inert=drawer==='chronicle';
    byId('branches').setAttribute('aria-expanded',String(drawer==='timelines'));
    byId('atlas').setAttribute('aria-expanded',String(drawer==='cladogram'));
    if (drawer!=='inspector') {
      byId('reticle').hidden=true;
      this.specimen.reset();
    }
    if (drawer==='cladogram') this.atlas.update(this.view.highlight,true);
    this.menu('');
    this.layout();
    // The timelines button follows the panels in reading order. Allow
    // keyboard users to enter and leave any panel without a full Tab cycle.
    if (keyboard) {
      if (drawer) byId(drawer).querySelector<HTMLButtonElement>('button:enabled:not([hidden])')?.focus();
      else if (previous) {
        const trigger={sandbox:'sandbox-toggle',inspector:'atlas',cladogram:'atlas',timelines:'branches',chronicle:'scenario'};
        byId(trigger[previous]).focus();
      }
    }
    this.redraw();
  }
  close() {
    if (this.drawer==='chronicle' && this.running) return;
    clearTimeout(this.touchSelection);
    this.view.release();
    if (this.drawer) this.show('');
  }
  invalidate() {
    this.atlas.reset();
    this.specimen.reset();
    this.refresh();
  }
  reset() {
    this.running=false;
    byId('loss').hidden=true;
    this.close();
    this.atlas.reset();
    this.tape.reset();
  }
  layout() {
    const rect=this.drawer && this.visible ? byId(this.drawer).getBoundingClientRect() : null;
    const under=matchMedia('(max-aspect-ratio: 1/1) and (max-width: 900px)').matches;
    const header=rect && under ? document.querySelector('.readout')!.getBoundingClientRect().bottom : 0;
    const offset=rect && !under ? this.drawer==='sandbox' ? -rect.right : innerWidth-rect.x : 0;
    this.camera.frameDrawer(offset,rect && under ? innerHeight-rect.y-header : 0);
  }

  private menu(name: string) {
    if (this.activeMenu && !name) {
      const trigger=byId(this.activeMenu), option=document.activeElement;
      if (option?.matches(':focus-visible') && trigger.parentElement!.contains(option)) trigger.focus();
    }
    if (name!=='camera') byId('manual-copy').hidden=true;
    for (const key of pickers) {
      const trigger = byId(key);
      byId(trigger.getAttribute('aria-controls')!).hidden = name !== key;
      trigger.setAttribute('aria-expanded',String(name === key));
    }
    this.activeMenu = name;
  }

  private chrome() {
    if (this.drawer==='sandbox') this.instruments.select('inspect');
    this.menu('');
    controls.hidden = !controls.hidden;
    this.view.chrome=this.visible;
    this.layout();
    if (this.visible) this.refresh();
    this.redraw();
  }

  private key(e: KeyboardEvent) {
    clearTimeout(this.touchSelection);
    if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
    if (e.target instanceof HTMLInputElement && e.code!=='Escape') return;
    if (e.code==='KeyM') { this.sound.toggle(); return; }
    if (this.locked) {
      if (e.code==='Escape' && this.reporting) {
        if (this.running) this.clock.proceed();
        else this.clock.dismiss(false);
      }
      return;
    }
    switch(e.code) {
      case 'Space':
        e.preventDefault();
        this.pause(!this.paused);
        break;
      case 'Comma': if (this.paused) this.tape.step(-1); break;
      case 'Period': if (this.paused) this.tape.step(1); break;
      case 'KeyR': this.go('overview'); break;
      case 'KeyC': this.chrome(); break;
      case 'BracketLeft': this.speed(this.speedIndex-1); break;
      case 'BracketRight': this.speed(this.speedIndex+1); break;
      case 'Escape':
        if (this.tape.busy || this.tape.dragging) this.tape.reset();
        else if (!this.visible) this.chrome();
        else if (this.activeMenu) {
          byId(this.activeMenu).focus();
          this.menu('');
        } else this.close();
        break;
      case 'Digit1': case 'Digit2': case 'Digit3': case 'Digit4': case 'Digit5':
        this.lens(lenses[Number(e.code.slice(-1))-1]);
        break;
    }
  }

  private go(view: Viewpoint) {
    this.camera.go(view);
    this.menu('');
    this.redraw();
  }
  private speed(index: number) {
    this.speedIndex = clamp(index,0,speeds.length-1);
    byId('speed').querySelector('span')!.textContent = this.rate+'×';
    items('rates').forEach((item,i)=>item.setAttribute('aria-pressed',String(i===this.speedIndex)));
    this.menu('');
  }
  private playback() {
    const b = byId('play'), command = this.paused ? 'Play' : 'Pause';
    b.classList.toggle('paused',this.paused);
    b.title = command+' (Space)';
    b.setAttribute('aria-label',command);
  }
  pause(value: boolean) {
    if (!value && (this.tape.busy || this.tape.dragging || this.instruments.busy || this.locked)) return;
    this.paused = value;
    if (value) this.refresh();
    this.playback();
    this.redraw();
  }

  refresh() {
    this.lastSecond=-1;
    this.update(true);
  }

  update(force=false,preview?:World) {
    const view=this.view;
    const index=slotFor(this.world,view.selected);
    if (view.selected && index<0) {
      const tag=view.selected;
      this.close();
      if (this.visible) {
        const note=byId('loss');
        note.textContent='Specimen #'+tag+' has died';
        note.hidden=false;
        clearTimeout(this.lossTime);
        this.lossTime=window.setTimeout(()=>{ note.hidden=true; },3000);
      }
    }
    if (!this.visible) return;
    if (this.drawer==='sandbox') this.instruments.ring();
    if (view.selected) {
      this.specimen.update(index,force);
      const point=view.project(view.selected)!;
      const ring=byId('reticle');
      ring.hidden=!point.onScreen;
      if (point.onScreen) {
        const diameter=clamp(2.76*point.r,40,Math.min(innerWidth,innerHeight)*0.64);
        ring.style.width=diameter+'px';
        ring.style.transform='translate3d('+(point.x-diameter/2)+'px,'+(point.y-diameter/2)+'px,0)';
      }
    }
    if (this.drawer==='cladogram') {
      if (view.highlight && !this.world.clades[view.highlight-1].population) {
        view.highlight=0;
        this.redraw();
      }
      this.atlas.update(view.highlight,force);
    }
    this.legend.update(this.world,view.lens,force);
    if (this.framing !== this.camera.framing) {
      this.framing = this.camera.framing;
      byId('camera').querySelector('span')!.textContent = views[this.framing];
      for (const button of byId('views').querySelectorAll<HTMLButtonElement>('[data-view]'))
        button.setAttribute('aria-pressed',String(button.dataset.view===this.framing));
    }
    const world=preview??this.world;
    const tick = this.tape.target??world.tick;
    const seconds = Math.floor(tick/HZ);
    if (this.lastSecond !== seconds || preview) {
      this.lastSecond = seconds;
      byId('generation').textContent = String(world.generation);
      byId('population').textContent = world.count.toLocaleString('en-US');
      counter.textContent = [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(pad).join(':');
      const active=world.vents.filter(v=>v.phase!=='dormant').length;
      byId('vents').textContent=String(active);
      byId('vent-noun').textContent=active===1 ? 'vent' : 'vents';
    }
    this.tape.update(force);
  }
}

export function message(text: string) {
  const region = byId('message');
  region.textContent = text;
  region.hidden = !text;
}

let toastTimer:number|undefined;
export function toast(text:string) {
  const region=byId('toast');
  clearTimeout(toastTimer);
  region.textContent=text;
  toastTimer=window.setTimeout(()=>{ region.textContent=''; },text.length<20 ? 1800 : 4400);
}

// A storage failure lasts for the session. Keep the warning legible
// alongside the census instead of covering the instruments or Time Tape.
export function storageNotice(text:string) {
  const region=byId('storage-notice');
  region.textContent=text ? 'Saving unavailable' : '';
  region.title=text;
  region.setAttribute('aria-label',text);
  region.hidden=!text;
}
