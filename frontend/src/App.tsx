import './App.css'

export default function App() {
  return (
    <main className="welcome">
      <header>
        <h1>FutureCrop</h1>
        <p className="subtitle">AI-Powered Agricultural Decision Support Platform</p>
        <p className="foundation-status">The frontend foundation is running.</p>
      </header>

      <section className="planned-modules" aria-labelledby="planned-modules">
        <h2 id="planned-modules">Planned modules</h2>
        <ul>
          <li>Crop Intelligence</li>
          <li>AgriWeather Intelligence</li>
          <li>Market Intelligence</li>
          <li>AI Farming Assistant</li>
          <li>Government Schemes Advisor</li>
        </ul>
      </section>
    </main>
  )
}
