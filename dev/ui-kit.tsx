import { render } from 'preact';
import { useState } from 'preact/hooks';
import { UI, UiRoot, UiButton, UiPanel, UiReadout, UiProgress, UiTabs, UiListRow, UiTooltip, UiMessage, UiField, UiStepper, UiChoice, UiToggle } from '../src/ui';
import './ui-kit.css';
function Gallery() {
  const [value, setValue] = useState(65),
    [tab, setTab] = useState('overview'),
    [on, setOn] = useState(true),
    [choice, setChoice] = useState('auto'),
    [selected, setSelected] = useState('first'),
    [clicks, setClicks] = useState(0);
  return <UiRoot><header class="guide-header"><div class="eyebrow">WATTCADE / SHARED UI</div><h1>One visual language.</h1><p>Shallow pixel keys, readable type and quiet surfaces. Canvas games read their colors from the same tokens.</p><a href="/docs/UI_STYLE_GUIDE.md">Read the implementation guide</a></header>
 <section class="palette" aria-label="UI colors">{Object.entries(UI.color).filter(([name])=>['background','surface','text','muted','accent','success','orange','violet','danger'].includes(name)).map(([name, color]) => <div><i style={{
          background: color
        }} /><span>{name}</span><small>{color}</small></div>)}</section>
 <div class="guide-columns"><section><div class="eyebrow">DOM / INTERACTIVE</div><h2>Components and states</h2><UiPanel><h3>Buttons</h3><div class="widget-row"><UiButton variant="primary" onClick={() => setClicks(n => n + 1)}>Primary</UiButton><UiButton onClick={() => setClicks(n => n + 1)}>Quiet</UiButton><UiButton focused>Focused</UiButton><UiButton selected>Selected</UiButton><UiButton disabled>Disabled</UiButton><UiButton busy>Loading</UiButton><UiButton variant="danger">Delete</UiButton><UiTooltip label="Button help">Use a gold primary for the next action. Keep secondary actions quiet.</UiTooltip></div><p class="muted" role="status">{clicks} primary or quiet actions</p></UiPanel>
 <UiPanel><h3>Readouts and progress</h3><div class="widget-row"><UiReadout label="Ride time" value="20:00" /><UiReadout label="Energy" value="211 kJ" /></div><UiProgress value={value / 100} label="Boost recharge" /><p class="muted">Boost · {value === 100 ? 'Ready' : `${value}% charged`}</p><UiField label="Progress"><UiStepper value={value} min={0} max={100} step={5} onChange={setValue} unit="%" /></UiField></UiPanel>
 <UiPanel><h3>Tabs and lists</h3><UiTabs label="Example view" items={[{
            value: 'overview',
            label: 'Overview'
          }, {
            value: 'progress',
            label: 'Progress'
          }, {
            value: 'locked',
            label: 'Locked',
            disabled: true
          }]} value={tab} onChange={setTab} /><p class="muted">{tab === 'overview' ? 'Your ride at a glance.' : 'Your next milestone is within reach.'}</p>{['first', 'second'].map((id, i) => <UiListRow selected={selected === id} onClick={() => setSelected(id)}>Upgrade {i + 1}<span>{selected === id ? 'Selected' : 'Available'}</span></UiListRow>)}</UiPanel>
 <UiPanel><h3>Fields</h3><UiField label="Control layout"><UiChoice value={choice} onChange={setChoice} options={[{
              value: 'auto',
              label: 'Auto'
            }, {
              value: 'touch',
              label: 'Touch'
            }, {
              value: 'controller',
              label: 'Controller'
            }]} /></UiField><UiField label="Sound"><UiToggle on={on} onChange={setOn} /></UiField></UiPanel>
 <UiPanel><h3>Empty, loading and error states</h3><div class="message-examples"><UiMessage title="Your queue is empty" tone="empty">Add music to build your next ride.</UiMessage><UiMessage title="Preparing your ride" busy>Keep pedaling while the scene loads.</UiMessage><UiMessage title="Could not load the scene" tone="error" action={<UiButton>Try again</UiButton>}>Your saved rider is still available.</UiMessage></div></UiPanel>
 </section>
 <section><UiPanel><h3>Adoption rules</h3><p>Respect the measured HUD insets, and keep touch actions at least 44 × 44 pixels. Read-only indicators can be compact.</p><p>Keep game art distinctive. Use these widgets for menus and information around it.</p><a href="/docs/UI_STYLE_GUIDE.md">API and integration examples</a></UiPanel></section></div>
 </UiRoot>;
}
render(<Gallery />, document.getElementById('app')!);
(window as any).__uiKitReady = true;
