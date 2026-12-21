//! Local document retrieval: splitting text into chunks and ranking them against a question
//! with BM25 keyword scoring. Pure functions; no files, network or model involved.

use std::collections::HashMap;

/// Target chunk size and the overlap carried into the next chunk, in characters.
pub const CHUNK_TARGET_CHARS: usize = 1200;
pub const CHUNK_OVERLAP_CHARS: usize = 150;

const BM25_K1: f64 = 1.5;
const BM25_B: f64 = 0.75;

/// Lowercased words of at least two letters or digits.
pub fn tokenize(text: &str) -> Vec<String> {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|word| word.chars().count() >= 2)
        .map(str::to_lowercase)
        .collect()
}

/// Splits `text` into chunks of roughly `CHUNK_TARGET_CHARS`, breaking at paragraph
/// boundaries where possible and repeating the tail of each chunk at the start of the next
/// so a sentence cut by a boundary is still found.
pub fn chunk_text(text: &str) -> Vec<String> {
    let mut chunks: Vec<String> = Vec::new();
    let mut current = String::new();

    let flush = |current: &mut String, chunks: &mut Vec<String>| {
        let trimmed = current.trim();
        if !trimmed.is_empty() {
            chunks.push(trimmed.to_string());
        }
        let tail: String = {
            let chars: Vec<char> = trimmed.chars().collect();
            let start = chars.len().saturating_sub(CHUNK_OVERLAP_CHARS);
            chars[start..].iter().collect()
        };
        *current = tail;
    };

    for paragraph in text.split("\n\n") {
        let paragraph = paragraph.trim();
        if paragraph.is_empty() {
            continue;
        }
        // A paragraph longer than a whole chunk is cut into pieces by character count.
        let pieces: Vec<String> = if paragraph.chars().count() > CHUNK_TARGET_CHARS {
            paragraph
                .chars()
                .collect::<Vec<char>>()
                .chunks(CHUNK_TARGET_CHARS)
                .map(|piece| piece.iter().collect())
                .collect()
        } else {
            vec![paragraph.to_string()]
        };
        for piece in pieces {
            if !current.is_empty()
                && current.chars().count() + piece.chars().count() > CHUNK_TARGET_CHARS
            {
                flush(&mut current, &mut chunks);
            }
            if !current.is_empty() {
                current.push_str("\n\n");
            }
            current.push_str(&piece);
        }
    }
    // The last flush must not emit a chunk that is only the overlap of the previous one.
    let only_overlap = chunks
        .last()
        .is_some_and(|last| last.ends_with(current.trim()));
    if !only_overlap {
        flush(&mut current, &mut chunks);
    }
    chunks
}

/// Ranks `documents` against `query` with BM25 and returns `(index, score)` for the best
/// `top_k` documents that share at least one word with the query, best first.
pub fn bm25_rank(documents: &[&str], query: &str, top_k: usize) -> Vec<(usize, f64)> {
    let query_terms: Vec<String> = {
        let mut terms = tokenize(query);
        terms.sort();
        terms.dedup();
        terms
    };
    if query_terms.is_empty() || documents.is_empty() || top_k == 0 {
        return Vec::new();
    }

    let tokenized: Vec<Vec<String>> = documents.iter().map(|doc| tokenize(doc)).collect();
    let average_len = tokenized.iter().map(Vec::len).sum::<usize>() as f64 / tokenized.len() as f64;
    let mut document_frequency: HashMap<&str, usize> = HashMap::new();
    for tokens in &tokenized {
        for term in &query_terms {
            if tokens.iter().any(|t| t == term) {
                *document_frequency.entry(term.as_str()).or_insert(0) += 1;
            }
        }
    }

    let total = tokenized.len() as f64;
    let mut scored: Vec<(usize, f64)> = tokenized
        .iter()
        .enumerate()
        .filter_map(|(index, tokens)| {
            let length = tokens.len() as f64;
            let mut score = 0.0;
            for term in &query_terms {
                let frequency = tokens.iter().filter(|t| *t == term).count() as f64;
                if frequency == 0.0 {
                    continue;
                }
                let containing = *document_frequency.get(term.as_str()).unwrap_or(&0) as f64;
                let idf = ((total - containing + 0.5) / (containing + 0.5) + 1.0).ln();
                let norm = 1.0 - BM25_B + BM25_B * length / average_len.max(1.0);
                score += idf * frequency * (BM25_K1 + 1.0) / (frequency + BM25_K1 * norm);
            }
            (score > 0.0).then_some((index, score))
        })
        .collect();
    scored.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
    scored.truncate(top_k);
    scored
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokenizes_words_across_languages_and_drops_single_letters() {
        assert_eq!(
            tokenize("Çalışma ZAMANI: llama.cpp v2, a b!"),
            ["çalışma", "zamani", "llama", "cpp", "v2"]
        );
    }

    #[test]
    fn chunks_respect_the_size_target_and_overlap() {
        assert!(chunk_text("  \n\n ").is_empty());
        assert_eq!(chunk_text("One short paragraph."), ["One short paragraph."]);

        let paragraph = "word ".repeat(100); // 500 chars
        let text = [paragraph.as_str(); 5].join("\n\n");
        let chunks = chunk_text(&text);
        assert!(chunks.len() >= 2, "long text is split");
        for chunk in &chunks {
            assert!(chunk.chars().count() <= CHUNK_TARGET_CHARS + CHUNK_OVERLAP_CHARS + 2);
        }
        // The start of the second chunk repeats the end of the first.
        let tail: String = chunks[0]
            .chars()
            .rev()
            .take(40)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect();
        assert!(chunks[1].contains(tail.trim()));

        // A single oversized paragraph is still cut down.
        let giant = "x".repeat(CHUNK_TARGET_CHARS * 2 + 10);
        assert!(chunk_text(&giant).len() >= 2);
    }

    #[test]
    fn bm25_puts_the_most_relevant_document_first_and_skips_unrelated_ones() {
        let documents = [
            "The invoice total is due within thirty days of delivery.",
            "Vacation requests must be approved by a manager two weeks ahead.",
            "Late invoice payments incur a two percent fee per month; the invoice lists the due date.",
        ];
        let ranked = bm25_rank(&documents, "When is the invoice due?", 5);
        let order: Vec<usize> = ranked.iter().map(|(index, _)| *index).collect();
        assert_eq!(order.len(), 2, "the vacation document shares no rare word");
        assert!(order.contains(&0) && order.contains(&2));
        assert!(ranked[0].1 >= ranked[1].1);

        assert_eq!(bm25_rank(&documents, "invoice", 1).len(), 1);
        assert!(bm25_rank(&documents, "zebra", 5).is_empty());
        assert!(bm25_rank(&documents, "?!", 5).is_empty());
        assert!(bm25_rank(&[], "invoice", 5).is_empty());
    }
}
