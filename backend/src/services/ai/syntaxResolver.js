/**
 * Resolves the most appropriate programming language, CLI, formal/mathematical
 * notation, or applied exercise representation for ANY (topic, nodeTitle, category).
 * Never forces programming syntax on non-programming subjects.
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
  if (/\b(cybersecurity|ethical hacking|penetration testing|pentest|digital forensics|malware analysis|web application security|owasp|network security|cryptography)\b/.test(combined)) {
    return {
      language: "Security CLI / Tool Commands & Analysis",
      isFormalNotation: true,
      guidance: "Use authentic defensive/authorized lab commands, packet/log excerpts, or cryptographic equations where appropriate.",
    };
  }
  if (/\b(big data|hadoop|hdfs|mapreduce|yarn|hive|sqoop|flume|apache spark|pyspark|nosql)\b/.test(combined)) {
    return {
      language: "Big Data CLI / HQL / PySpark",
      isFormalNotation: false,
      guidance: "Use appropriate Hadoop/Sqoop/HDFS CLI commands, HiveQL, or PySpark snippets matching the concept.",
    };
  }
  if (/\b(kubernetes|k8s|docker|helm|terraform|cloud computing|devops)\b/.test(combined)) {
    return {
      language: "YAML Manifests / CLI",
      isFormalNotation: false,
      guidance: "Use concise YAML configuration manifests, kubectl/docker commands, or architecture notes.",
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
  if (/\b(python|machine learning|deep learning|generative ai|rag|transformer|gradient descent|pytorch|langchain|data science)\b/.test(combined)) {
    return {
      language: "Python",
      isFormalNotation: /\b(gradient descent|loss function|attention|backprop)\b/.test(combined),
      guidance: "Use Python (and mathematical equations where relevant for ML/DL).",
    };
  }
  if (/\b(c\+\+|cpp)\b/.test(combined)) {
    return { language: "C++", isFormalNotation: false, guidance: "Use modern C++." };
  }
  if (/\b(quantum|schr[oö]dinger|wave function|superposition|entanglement|tunneling|physics|mechanics|electromagnet|thermodynam|chemistry|mathematics|algebra|calculus|statistics|probability|economics|finance|accounting)\b/.test(combined)) {
    return {
      language: "Mathematical Notation & Worked Derivation",
      isFormalNotation: true,
      guidance: "Use clear equations, symbolic notation, units, and step-by-step worked derivations. Do NOT force programming code.",
    };
  }
  if (/\b(biology|genetics|cell|anatomy|history|geography|psychology|sociology|supply chain|inventory|marketing|management|communication|business|law)\b/.test(combined)) {
    return {
      language: "Applied Case Exercise / Framework",
      isFormalNotation: true,
      guidance: "Provide a concrete applied scenario, structured framework, or analytical exercise. Do NOT force programming code.",
    };
  }
  if (category === "core_cs" || category === "advanced_cs") {
    return {
      language: "Pseudocode / Formal Notation",
      isFormalNotation: true,
      guidance: "Use clear algorithm pseudocode, mathematical notation, or domain-appropriate syntax.",
    };
  }
  if (category === "programming_language" || category === "web_development") {
    return {
      language: `${topic || "Programming"} Code`,
      isFormalNotation: false,
      guidance: "Use clean, idiomatic code examples in the relevant language.",
    };
  }

  return {
    language: "Practical Exercise / Relevant Notation",
    isFormalNotation: true,
    guidance: "Choose the most natural representation for this topic (worked formula, diagram, CLI command, structured scenario, or code only if directly relevant).",
  };
}
