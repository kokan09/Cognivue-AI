import React, { useState, useEffect, useRef } from 'react'
import { searchTechAndTopics, getAllTechnologies } from '../service/curriculumService'
import behaviorTracker from '../service/behaviorTracker'

const ACADEMIC_SUBJECT_SUGGESTIONS = [
  { id: 'Computer Networks', name: 'Computer Networks', category: 'Core CS', icon: '🌐', description: 'OSI & TCP/IP models, Data Link, IP/Subnetting, Routing, TCP/UDP, Congestion Control & Security.' },
  { id: 'DBMS', name: 'DBMS (Database Management Systems)', category: 'Core CS', icon: '🗄️', description: 'Relational Model, SQL, Normalization (1NF–BCNF), ACID Transactions & Concurrency Control.' },
  { id: 'Operating Systems', name: 'Operating Systems', category: 'Core CS', icon: '⚙️', description: 'Processes, CPU Scheduling, Synchronization, Deadlocks, Virtual Memory & File Systems.' },
  { id: 'Object-Oriented Programming', name: 'Object-Oriented Programming', category: 'Core CS', icon: '🧩', description: 'Classes, Encapsulation, Inheritance, Polymorphism, Abstraction & Design Principles.' },
  { id: 'Theory of Computation', name: 'Theory of Computation', category: 'Core CS', icon: '🔁', description: 'DFA/NFA, Regular Expressions, Context-Free Grammars, Pushdown Automata & Turing Machines.' },
  { id: 'Compiler Design', name: 'Compiler Design', category: 'Core CS', icon: '🛠️', description: 'Lexical Analysis, LL/LR Parsing, Semantic Analysis, IR & Code Optimization.' },
  { id: 'Computer Organization and Architecture', name: 'Computer Organization & Architecture', category: 'Core CS', icon: '🖥️', description: 'Instruction Cycle, Control Unit, Pipelining, Cache & Memory Hierarchy, I/O.' },
  { id: 'Blockchain Technology', name: 'Blockchain Technology', category: 'Advanced CS', icon: '⛓️', description: 'Cryptographic Hashing, Merkle Trees, Consensus (PoW/PoS/BFT) & Smart Contracts.' },
  { id: 'Machine Learning', name: 'Machine Learning', category: 'Advanced CS', icon: '🤖', description: 'Supervised/Unsupervised Learning, Regression, Trees, Neural Networks & Evaluation.' },
]

function TechSearchDropdown({
  onSelectTopic,
  selectedTopicId,
  mode = 'general',
  onModeChange,
  scope = 'subject',
  onScopeChange,
}) {
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState([])
  const [matchedTechnologies, setMatchedTechnologies] = useState([])
  const [matchedSubjects, setMatchedSubjects] = useState([])
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef(null)

  useEffect(() => {
    const trimmed = query.trim().toLowerCase()
    if (trimmed.length > 0) {
      const allTechs = getAllTechnologies()
      const matchingTechs = allTechs.filter(
        t => t.name.toLowerCase().includes(trimmed) || t.id.toLowerCase().includes(trimmed)
      )
      setMatchedTechnologies(matchingTechs)

      const matchingAcademic = ACADEMIC_SUBJECT_SUGGESTIONS.filter(
        s =>
          s.name.toLowerCase().includes(trimmed) ||
          s.id.toLowerCase().includes(trimmed) ||
          s.description.toLowerCase().includes(trimmed)
      )
      setMatchedSubjects(matchingAcademic)

      const topicResults = searchTechAndTopics(query)
      setSuggestions(topicResults)
      setIsOpen(true)
    } else {
      setMatchedTechnologies([])
      setMatchedSubjects([])
      setSuggestions([])
      setIsOpen(false)
    }
  }, [query])

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [])

  const handleSelect = (techOrTopicId, source = 'autocomplete') => {
    if (!techOrTopicId) return
    behaviorTracker.track('search', {
      topic: techOrTopicId,
      value: { query: query.trim() || techOrTopicId, source, mode, scope },
    })
    onSelectTopic(techOrTopicId)
    setIsOpen(false)
  }

  const handleSubmit = (e) => {
    if (e) e.preventDefault()
    const trimmed = query.trim()
    if (!trimmed) return

    // Prefer exact free-text when user types a specific unit/chapter or academic subject
    const exactTech = matchedTechnologies.find(
      (t) => t.name.toLowerCase() === trimmed.toLowerCase() || t.id.toLowerCase() === trimmed.toLowerCase()
    )
    const exactAcademic = matchedSubjects.find(
      (s) => s.id.toLowerCase() === trimmed.toLowerCase() || s.name.toLowerCase() === trimmed.toLowerCase()
    )

    if (exactAcademic) {
      handleSelect(exactAcademic.id, 'free_text')
    } else if (exactTech) {
      handleSelect(exactTech.id, 'free_text')
    } else {
      handleSelect(trimmed, 'free_text')
    }
  }

  return (
    <form className="tech-search-section" ref={containerRef} onSubmit={handleSubmit}>
      {/* Learning Mode & Scope Controls */}
      <div className="learning-mode-controls" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', justifyContent: 'center', marginBottom: '0.85rem', alignItems: 'center' }}>
        <div className="mode-toggle-group" role="group" aria-label="Learning mode" style={{ display: 'inline-flex', background: 'var(--surface-alt)', border: '1px solid var(--border)', borderRadius: '999px', padding: '0.2rem' }}>
          <button
            type="button"
            className={`mode-toggle-btn ${mode === 'general' ? 'is-active' : ''}`}
            onClick={() => onModeChange?.('general')}
            style={{
              padding: '0.35rem 0.9rem',
              borderRadius: '999px',
              border: 'none',
              cursor: 'pointer',
              fontSize: '0.82rem',
              fontWeight: 600,
              background: mode === 'general' ? 'var(--accent)' : 'transparent',
              color: mode === 'general' ? '#14110f' : 'var(--text-muted)',
            }}
          >
            General Mode
          </button>
          <button
            type="button"
            className={`mode-toggle-btn ${mode === 'academic' ? 'is-active' : ''}`}
            onClick={() => onModeChange?.('academic')}
            style={{
              padding: '0.35rem 0.9rem',
              borderRadius: '999px',
              border: 'none',
              cursor: 'pointer',
              fontSize: '0.82rem',
              fontWeight: 600,
              background: mode === 'academic' ? 'var(--accent)' : 'transparent',
              color: mode === 'academic' ? '#14110f' : 'var(--text-muted)',
            }}
          >
            Academic / MU Mode
          </button>
        </div>

        {mode === 'academic' && (
          <div className="scope-selector-group" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
            <label htmlFor="academic-scope-select" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              Scope:
            </label>
            <select
              id="academic-scope-select"
              value={scope}
              onChange={(e) => onScopeChange?.(e.target.value)}
              style={{
                background: 'var(--surface-alt)',
                color: 'var(--text)',
                border: '1px solid var(--border)',
                borderRadius: '8px',
                padding: '0.32rem 0.65rem',
                fontSize: '0.82rem',
              }}
            >
              <option value="subject">Complete Subject</option>
              <option value="unit">Unit / Module</option>
              <option value="chapter">Chapter</option>
              <option value="concept">Deep Concept</option>
            </select>
          </div>
        )}
      </div>

      {/* Search Input Bar */}
      <div className="tech-search-bar-wrapper">
        <span className="tech-search-icon" aria-hidden="true">🔍</span>
        <input
          type="text"
          className="tech-search-input"
          placeholder={
            mode === 'academic'
              ? 'Search any CS subject, unit, or chapter (e.g. Computer Networks, DBMS, TOC, Deadlocks)...'
              : 'Search any topic (e.g. Python, Computer Networks, DBMS, Operating Systems, Blockchain)...'
          }
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => {
            if (query.trim().length > 0) setIsOpen(true)
          }}
          aria-expanded={isOpen}
          aria-autocomplete="list"
        />

        {query && (
          <button
            type="button"
            className="tech-search-clear-btn"
            onClick={() => {
              setQuery('')
              setIsOpen(false)
            }}
            aria-label="Clear search query"
          >
            ✕
          </button>
        )}

        <button
          type="submit"
          className="tech-search-submit-btn"
          title="Search"
        >
          <span>Search</span>
          <span className="enter-key-badge">⏎</span>
        </button>
      </div>

      {/* Autocomplete Dropdown */}
      {isOpen && (matchedSubjects.length > 0 || matchedTechnologies.length > 0 || suggestions.length > 0) && (
        <div className="tech-dropdown-menu" role="listbox">
          {/* 1. CORE & ADVANCED CS SUBJECTS */}
          {matchedSubjects.length > 0 && (
            <div className="dropdown-section tech-graph-section">
              <div className="dropdown-header">
                <span>Computer Science &amp; Engineering Subjects</span>
                <small>Domain-aware knowledge graph</small>
              </div>
              <div className="dropdown-list">
                {matchedSubjects.map((subj) => (
                  <button
                    key={subj.id}
                    type="button"
                    className="dropdown-item tech-graph-item"
                    onClick={() => handleSelect(subj.id)}
                  >
                    <div className="dropdown-item-main">
                      <div className="dropdown-tech-header-row">
                        <span className="tech-emoji-icon">{subj.icon}</span>
                        <strong className="dropdown-topic-title">{subj.name}</strong>
                        <span className="graph-tag-badge">{subj.category}</span>
                      </div>
                      <p className="dropdown-topic-summary">{subj.description}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 2. MATCHING SKILLS & ROADMAPS */}
          {matchedTechnologies.length > 0 && (
            <div className="dropdown-section tech-graph-section">
              <div className="dropdown-header">
                <span>Available Skills &amp; Roadmaps</span>
                <small>Select to view full roadmap</small>
              </div>
              <div className="dropdown-list">
                {matchedTechnologies.map((tech) => (
                  <button
                    key={tech.id}
                    type="button"
                    className="dropdown-item tech-graph-item"
                    onClick={() => handleSelect(tech.id)}
                  >
                    <div className="dropdown-item-main">
                      <div className="dropdown-tech-header-row">
                        <span className="tech-emoji-icon">{tech.icon}</span>
                        <strong className="dropdown-topic-title">{tech.name}</strong>
                        <span className="graph-tag-badge">START LEARNING</span>
                      </div>
                      <p className="dropdown-topic-summary">{tech.description}</p>
                    </div>
                    <div className="dropdown-item-meta">
                      <span className="topic-module-count">{tech.topicCount} Concepts →</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 3. MATCHING TOPICS & SUB-CONCEPTS */}
          {suggestions.length > 0 && (
            <div className="dropdown-section topics-section">
              <div className="dropdown-header">
                <span>Topics &amp; Concepts ({suggestions.length})</span>
                <small>Jump directly to topic</small>
              </div>
              <div className="dropdown-list">
                {suggestions.slice(0, 6).map((item) => (
                  <button
                    key={`${item.techId}-${item.topicId}`}
                    type="button"
                    className="dropdown-item"
                    onClick={() => handleSelect(item.title || item.topicTitle || item.topicId)}
                  >
                    <div className="dropdown-item-main">
                      <strong className="dropdown-topic-title">{item.title || item.topicTitle}</strong>
                      <p className="dropdown-topic-summary">{item.techName}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </form>
  )
}

export default TechSearchDropdown
