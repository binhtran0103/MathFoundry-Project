import Icon from './components/Icon.jsx'
import Cards from './components/Cards.jsx'
import AccountForm from './components/AccountForm.jsx'
import PublicationForm from './components/PublicationForm.jsx'
import CatalogPreview from './components/CatalogPreview.jsx'
import { examples } from '../models/catalog.js'
import ProblemEditorView from './ProblemEditorView.jsx'
import WorksheetGeneratorView from './WorksheetGeneratorView.jsx'
import CatalogView from './CatalogView.jsx'
import UserLibraryView from './UserLibraryView.jsx'
import './styles/App.css'

// Renders the workspace pages using the worksheet controller.
export default function MathFoundryView({ controller }) {
  const { page, title, designTitle, saved, profile, modal, setModal, notice, error, setError, publication, activePublication, openPublication, submitPublication,
    help, setHelp, navigate, useTemplate, generateFromCanvas, save, remove, authenticate,
    signOut, openAccount, busy, worksheetSources } = controller
  const navItems = [['Overview', 'grid'], ['Design a Problem', 'pen'], ['Create worksheet', 'print'], ['Explore catalog', 'book'], ['My library', 'folder']]
  const isProblemEditor = page === 'Design a Problem'
  const isWorksheetGenerator = page === 'Create worksheet'

  return <div className="app-shell">
    <aside className="sidebar"><a className="brand" href="#" onClick={e => { e.preventDefault(); navigate('Overview') }}><span className="brand-mark">m<span>ƒ</span></span><span>MathFoundry<span className="brand-dot">.</span></span></a><div className="workspace-label">TEACHER WORKSPACE</div><nav>{navItems.map(([label, icon]) => <button className={page === label ? 'nav-item active' : 'nav-item'} key={label} aria-current={page === label ? 'page' : undefined} title={label} onClick={() => navigate(label)}><Icon name={icon}/>{label}{label === 'My library' && <span className="nav-count">{saved.length}</span>}</button>)}</nav><div className="sidebar-note"><span className="little-spark">✦</span><h3>Less prep.<br/>More possibilities.</h3><p>A little inspiration for your next great lesson.</p><button onClick={() => navigate('Explore catalog')}>Find your next worksheet <Icon name="arrow" size={16}/></button></div><div className="sidebar-bottom"><button className="nav-item" onClick={() => setHelp(true)}><span className="help-icon">?</span>Quick guide</button><button className="profile" onClick={openAccount}><span className="avatar">{profile?.name?.slice(0,1).toUpperCase() || 'T'}</span><span><strong>{profile?.name || 'Teacher workspace'}</strong><small>{profile ? 'Manage account' : 'Sign in or create an account'}</small></span><Icon name="chevron" size={16}/></button></div></aside>
    <div className="main-shell"><header className="topbar"><div><span className="breadcrumb">Workspace</span><Icon name="chevron" size={13}/><span>{page}</span></div><div><button className="avatar small" onClick={openAccount} aria-label="Open account">{profile?.name?.slice(0,1).toUpperCase() || 'T'}</button></div></header>
    <main>
    {page === 'Overview' && <>
      <div className="page-heading"><div><div className="eyebrow">A FRESH PAGE STARTS HERE</div><h1>Good lessons start with you<span>.</span></h1><p>Turn your teaching ideas into worksheets that just click.</p></div><button className="primary" onClick={() => navigate('Create worksheet')}><Icon name="plus" size={18}/>Create worksheet</button></div>
      <section className="hero-banner"><div className="hero-copy"><span className="pill"><span>✦</span> MADE FOR YOUR CLASSROOM</span><h2>Your lesson.<br/>Your numbers.<br/><em>Your worksheet.</em></h2><p>Design the problems. Set the possibilities.<br/>We’ll take care of the practice.</p><button className="primary" onClick={() => navigate('Design a Problem')}>Design a Problem <Icon name="arrow" size={18}/></button><small>No blank-page feeling required.</small></div><div className="hero-art" aria-hidden="true"><span className="art-star">✳</span><span className="float-symbol plus-symbol">+</span><div className="hero-paper"><div className="paper-top"><span>MATHFOUNDRY / PRACTICE SERIES</span><span>№ 01</span></div><h3>A little practice.<br/>A lot of possibility.</h3><div className="paper-sub">Name __________________  Date __________</div><div className="hero-sums"><span><small>01</small>24 + 18 = <i/></span><span><small>02</small>36 + 27 = <i/></span><span><small>03</small>52 + 16 = <i/></span><span><small>04</small>43 + 29 = <i/></span><span><small>05</small>65 + 12 = <i/></span><span><small>06</small>17 + 34 = <i/></span></div><div className="paper-foot">Big ideas begin with small steps. <span>✦</span></div></div><div className="floating-tag"><span className="check-circle"><Icon name="check" size={14}/></span> A perfect fit for your lesson</div><span className="float-symbol divide-symbol">÷</span></div></section>
      <section className="workflow-strip">{[['pen','Design your way','Custom problems. Your rules.'],['refresh','Make every sheet unique','Smart numbers, fresh practice.'],['book','Share a little inspiration','A whole community of ideas.']].map(([icon, name, desc],i) => <div key={name}><span className={`feature-icon feature-${i}`}><Icon name={icon}/></span><div><h3>{name}</h3><p>{desc}</p></div>{i < 2 && <span className="feature-divider"/>}</div>)}</section>
      <section className="featured"><div className="section-heading"><div><div className="eyebrow">A LITTLE INSPIRATION</div><h2>Ready for your next lesson</h2><p>Start with a community favorite. Make it your own.</p></div><button className="text-button" onClick={() => navigate('Explore catalog')}>Explore the catalog <Icon name="arrow" size={17}/></button></div><Cards onOpen={useTemplate} onRemove={remove} items={examples.slice(0,3)}/></section>
      <div className="bottom-note"><span>✦</span> Thoughtfully made for the people who make a difference.</div>
    </>}
    {(isProblemEditor || isWorksheetGenerator) && <>
      <div className="page-heading">
        {isProblemEditor ? <h1>Design a Problem</h1> : <div><div className="eyebrow">FROM IDEA TO HANDOUT</div><h1>Your worksheet workshop<span>.</span></h1><p>A little structure. Endless possibilities.</p></div>}
        <div className="catalog-actions">
          <button className="secondary" onClick={() => { setModal('save'); setError('') }}><Icon name="save" size={17}/>Save work</button>
          <button className="primary" disabled={busy} onClick={() => openPublication()}>{activePublication ? 'Update catalog publication' : 'Publish to Catalog'}</button>
        </div>
      </div>
      {!isProblemEditor && error && <div className="error" role="alert">{error}</div>}
    </>}
    {isProblemEditor && <>
      <div className="builder-layout design-mode">
        <ProblemEditorView controller={controller}/>
      </div>
      <div className="generate-dock"><button className="primary" onClick={generateFromCanvas}>Generate worksheet <Icon name="arrow" size={17}/></button></div>
    </>}
    {isWorksheetGenerator && <div className="builder-layout worksheet-mode">
      <WorksheetGeneratorView controller={controller}/>
    </div>}
    {page === 'Explore catalog' && <CatalogView controller={controller}/>}
    {page === 'My library' && <UserLibraryView controller={controller}/>}
    </main><footer className="app-footer"><span>MathFoundry<span className="brand-dot">.</span> <span className="footer-tag">Made for the way you teach.</span></span></footer></div>
    {notice && <div className="toast" role="status"><Icon name="check" size={18}/>{notice}</div>}
    {(modal || help) && <div className="modal-backdrop" onClick={() => { setModal(null); setHelp(false) }}><section className={modal === 'catalog-preview' && !help ? 'modal catalog-preview-modal' : 'modal'} role="dialog" aria-modal="true" aria-labelledby="modal-title" onClick={e => e.stopPropagation()}><button className="modal-close" aria-label="Close dialog" onClick={() => { setModal(null); setHelp(false) }}><Icon name="close"/></button>{help ? <><h2 id="modal-title">Getting started with MathFoundry</h2><ol className="demo-steps"><li><strong>Start with an idea.</strong> Open the workshop or choose a catalog template.</li><li><strong>Make it yours.</strong> Set operand ranges, choose an operation, and define the solution.</li><li><strong>Generate and fine-tune.</strong> Reroll one number, manually edit another, and reveal the answers.</li><li><strong>Keep and share.</strong> Save to your library or publish to the shared catalog.</li><li><strong>Bring it to class.</strong> Print the worksheet or choose “Save as PDF” in the print dialog.</li></ol></> : modal === 'profile' ? <AccountForm profile={profile} busy={busy} error={error} clearError={() => setError('')} authenticate={authenticate} signOut={signOut}/> : modal === 'publish' ? <PublicationForm publication={publication} title={isProblemEditor ? designTitle : title} error={error} busy={busy} onSubmit={submitPublication}/> : modal === 'catalog-preview' ? <CatalogPreview controller={controller}/> : <><div className="eyebrow">KEEP THE GOOD IDEAS</div><h2 id="modal-title">Save it for your next lesson.</h2><p className="modal-intro">“{isProblemEditor ? designTitle : title}” will be saved {profile ? 'to your account' : 'in this browser'}.</p>{error && <div className="error" role="alert">{error}</div>}<div className="save-options"><button className={isProblemEditor ? 'secondary' : 'primary'} disabled={busy} onClick={() => save('Worksheet')}><Icon name="save" size={17}/>Save worksheet</button><button className={isProblemEditor ? 'primary' : 'secondary'} disabled={busy} onClick={() => save('Problem design')}>{isWorksheetGenerator && worksheetSources.length > 1 ? 'Save first problem design' : 'Save problem design'}</button></div></>}</section></div>}
  </div>
}
