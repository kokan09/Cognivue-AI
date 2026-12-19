/**
 * Resolves the most appropriate programming language, query language, CLI,
 * or formal notation for a given (topic, nodeTitle, category) context.
 */
export function resolveSyntaxContext(topic = "", nodeTitle = "", category = "other_technical") {
  const combined = `${topic} ${nodeTitle}`.toLowerCase();

  if (/\b(smart contracts?|solidity|ethereum|evm|dapps?|erc-?20|web3)\b/.test(combined)) {
    return {
      language: "Solidity",
      isFormalNotation: false,
      guidance: "Use Solidity (pragma solidity ^0.8.x, contract, state variables, events, modifiers).",
    };
  }
  if (/\b(blockchain|consensus|proof of work|proof of stake|merkle|byzantine|distributed ledger)\b/.test(combined)) {
    return {
      language: "Algorithm Pseudocode / Solidity",
      isFormalNotation: true,
      guidance: "Use clear consensus/hashing pseudocode or Solidity snippet where appropriate.",
    };
  }
  if (/\b(sql|dbms|database|normaliz\w*|relational|acid|serializab\w*|transactions?|bcnf|1nf|2nf|3nf)\b/.test(combined)) {
    return {
      language: /\b(normaliz\w*|1nf|2nf|3nf|bcnf|functional dependenc\w*|serializab\w*|acid)\b/.test(combined)
        ? "Relational Algebra / SQL"
        : "SQL",
      isFormalNotation: /\b(normaliz\w*|1nf|2nf|3nf|bcnf|functional dependenc\w*|serializab\w*)\b/.test(combined),
      guidance: "Use SQL DDL/DML queries, functional dependency notation (X -> Y), or schedule notation.",
    };
  }
  if (/\b(theory of computation|toc|automata|dfa|nfa|regular expression|pumping lemma|context-free|cfg|pushdown|turing machine|decidab)\b/.test(combined)) {
    return {
      language: "Formal Automata & Grammar Notation",
      isFormalNotation: true,
      guidance: "Use formal 5-tuple/7-tuple definitions, transition functions δ(q, a), production rules (S -> aSb), or regex.",
    };
  }
  if (/\b(compiler|lexical|parsing|ll\(1\)|lr\(0\)|slr|lalr|ast|intermediate code|three-address)\b/.test(combined)) {
    return {
      language: "BNF Grammar / Regex / Three-Address Code",
      isFormalNotation: true,
      guidance: "Use BNF/CFG production rules, regular expressions, FIRST/FOLLOW sets, or 3-address IR.",
    };
  }
  if (/\b(operating system|kernel|monolithic|microkernel|process|scheduling|deadlock|semaphore|mutex|paging|virtual memory|shell|linux)\b/.test(combined)) {
    return {
      language: /\b(shell|bash|command|cli)\b/.test(combined) ? "Bash / Linux Shell" : "C / System Pseudocode",
      isFormalNotation: false,
      guidance: "Use C system calls (fork, exec, pthread) or scheduling/Gantt trace & pseudocode.",
    };
  }
  if (/\b(computer network|tcp|udp|ip|subnet|routing|osi|http|dns|arp|icmp|socket)\b/.test(combined)) {
    return {
      language: /\b(socket)\b/.test(combined) ? "Python / C Sockets" : "Protocol & Packet Notation / CLI",
      isFormalNotation: true,
      guidance: "Use packet/header layouts, CIDR subnetting calculations, routing tables, or socket pseudocode.",
    };
  }
  if (/\b(react|jsx|tsx)\b/.test(combined)) {
    return { language: "JSX / JavaScript", isFormalNotation: false, guidance: "Use modern React JSX & hooks." };
  }
  if (/\b(mern|node\.?js|express|javascript|rest api)\b/.test(combined)) {
    return { language: "JavaScript (ES6+)", isFormalNotation: false, guidance: "Use modern JavaScript / Node.js." };
  }
  if (/\b(java|spring|jvm)\b/.test(combined) && !/\bjavascript\b/.test(combined)) {
    return { language: "Java", isFormalNotation: false, guidance: "Use idiomatic Java." };
  }
  if (/\b(python|machine learning|deep learning|generative ai|rag|transformer|gradient descent|pytorch|langchain)\b/.test(combined)) {
    return {
      language: "Python",
      isFormalNotation: /\b(gradient descent|loss function|attention|backprop)\b/.test(combined),
      guidance: "Use Python (and mathematical equations where relevant for ML/DL).",
    };
  }
  if (/\b(c\+\+|cpp)\b/.test(combined)) {
    return { language: "C++", isFormalNotation: false, guidance: "Use modern C++." };
  }
  if (category === "core_cs" || category === "advanced_cs") {
    return {
      language: "Pseudocode / Formal Notation",
      isFormalNotation: true,
      guidance: "Use clear algorithm pseudocode, mathematical notation, or domain-appropriate syntax.",
    };
  }

  return {
    language: "Code / Pseudocode",
    isFormalNotation: false,
    guidance: "Use the most natural programming language or formal notation for this concept.",
  };
}
