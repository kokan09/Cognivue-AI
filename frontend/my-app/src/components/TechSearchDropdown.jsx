import React, { useState, useEffect, useRef } from 'react'
import { searchTechAndTopics, getAllTechnologies } from '../service/curriculumService'
import behaviorTracker from '../service/behaviorTracker'

function TechSearchDropdown({ onSelectTopic, selectedTopicId }) {
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState([])
  const [matchedTechnologies, setMatchedTechnologies] = useState([])
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef(null)

  useEffect(() => {
    const trimmed = query.trim().toLowerCase()
    if (trimmed.length > 0) {
      // Find matching technologies for Knowledge Graph direct jump
      const allTechs = getAllTechnologies()
      const matchingTechs = allTechs.filter(
        t => t.name.toLowerCase().includes(trimmed) || t.id.toLowerCase().includes(trimmed)
      )
      setMatchedTechnologies(matchingTechs)

      // Find matching individual topics
      const topicResults = searchTechAndTopics(query)
      setSuggestions(topicResults)
      setIsOpen(true)
    } else {
      setMatchedTechnologies([])
      setSuggestions([])
      setIsOpen(false)
    }
  }, [query])

  // Close dropdown on outside click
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
    behaviorTracker.track('search', { topic: techOrTopicId, value: { query: query.trim() || techOrTopicId, source } })
    onSelectTopic(techOrTopicId)
    setIsOpen(false)
  }

  const handleSubmit = (e) => {
    if (e) e.preventDefault()
    const trimmed = query.trim()
    if (!trimmed) return

    // If exact or matched technology exists, pass it, otherwise pass user query
    if (matchedTechnologies.length > 0) {
      handleSelect(matchedTechnologies[0].id, 'free_text')
    } else if (suggestions.length > 0) {
      handleSelect(suggestions[0].topicId, 'free_text')
    } else {
      handleSelect(trimmed, 'free_text')
    }
  }

  return (
    <form className="tech-search-section" ref={containerRef} onSubmit={handleSubmit}>
      {/* Search Input Bar */}
      <div className="tech-search-bar-wrapper">
        <span className="tech-search-icon" aria-hidden="true">🔍</span>
        <input
          type="text"
          className="tech-search-input"
          placeholder="What do you want to learn? (e.g. Java, Python, React, MERN, Node.js)..."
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
      {isOpen && (matchedTechnologies.length > 0 || suggestions.length > 0) && (
        <div className="tech-dropdown-menu" role="listbox">
          {/* 1. MATCHING SKILLS & ROADMAPS */}
          {matchedTechnologies.length > 0 && (
            <div className="dropdown-section tech-graph-section">
              <div className="dropdown-header">
                <span>Available Skills & Roadmaps</span>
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

          {/* 2. MATCHING TOPICS & SUB-CONCEPTS */}
          {suggestions.length > 0 && (
            <div className="dropdown-section topics-section">
              <div className="dropdown-header">
                <span>Topics & Concepts ({suggestions.length})</span>
                <small>Jump directly to topic</small>
              </div>
              <div className="dropdown-list">
                {suggestions.map((item) => (
                  <button
                    key={item.topicId}
                    type="button"
                    className={`dropdown-item ${selectedTopicId === item.topicId ? 'active' : ''}`}
                    onClick={() => handleSelect(item.topicId)}
                  >
                    <div className="dropdown-item-main">
                      <span className="dropdown-tech-badge">
                        {item.techIcon} {item.techName}
                      </span>
                      <strong className="dropdown-topic-title">{item.title}</strong>
                      <p className="dropdown-topic-summary">{item.summary}</p>
                    </div>
                    <div className="dropdown-item-meta">
                      <span className="topic-level-tag">{item.level}</span>
                      <span className="topic-module-count">{item.moduleCount} Modules →</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {isOpen && query.trim().length > 0 && matchedTechnologies.length === 0 && suggestions.length === 0 && (
        <div className="tech-dropdown-menu no-results-dropdown">
          <div className="dropdown-no-results">
            <span>🔎 No exact match for "{query}"</span>
            <small>Press Enter to search for "{query}".</small>
          </div>
        </div>
      )}
    </form>
  )
}

export default TechSearchDropdown
