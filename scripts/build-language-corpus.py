#!/usr/bin/env python3
"""Build reproducible graded vocabulary and expression candidate assets.

Raw source archives are cached under .runtime and are not committed. Generated
JSON keeps source and licence metadata so candidates can be reviewed before
they are promoted into the curated scenario seed.
"""

from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import io
import json
import math
import os
import re
import time
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

import openpyxl
from scrapling.fetchers import Fetcher
from sudachipy import dictionary, tokenizer


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_CACHE = ROOT / ".runtime" / "language-corpus-cache"
DEFAULT_OUTPUT = ROOT / "data" / "language-learning" / "corpus"
SEED_PATH = ROOT / "data" / "language-learning" / "seed-content-v1.json"
PIPELINE_VERSION = "language-corpus-v1"
USER_AGENT = "IELTS-Speaking-AI language corpus builder/1.0"

SOURCES = {
    "cefrj_1_6": {
        "title": "CEFR-J Wordlist Version 1.6",
        "version": "1.6",
        "homepage_url": "https://www.cefr-j.org/download.html",
        "artifact_url": "https://www.cefr-j.org/data/CEFRJ_wordlist_ver1.6.zip",
        "artifact_name": "CEFRJ_wordlist_ver1.6.zip",
        "expected_page_text": "CEFR-J Wordlist",
        "license": "Copyright Tono Laboratory at TUFS; research and commercial use permitted with acknowledgement",
        "attribution": "The CEFR-J Wordlist Version 1.6. Compiled by Yukio Tono, Tokyo University of Foreign Studies.",
    },
    "ngsl_1_2": {
        "title": "New General Service List 1.2 with basic statistics",
        "version": "1.2",
        "homepage_url": "https://www.newgeneralservicelist.com/new-general-service-list",
        "artifact_url": "https://www.newgeneralservicelist.com/s/NGSL_12_stats.csv",
        "artifact_name": "NGSL_12_stats.csv",
        "expected_page_text": "NGSL 1.2 Downloadable Word Lists",
        "license": "CC BY-SA 4.0",
        "attribution": "New General Service List by Browne, Culligan, and Phillips.",
    },
    "jmdict": {
        "title": "JMdict Japanese-Multilingual Dictionary",
        "version": "current release at retrieval time",
        "homepage_url": "https://www.edrdg.org/jmdict/j_jmdict.html",
        "artifact_url": "https://www.edrdg.org/pub/Nihongo/JMdict_e.gz",
        "artifact_name": "JMdict_e.gz",
        "expected_page_text": "JMdict",
        "license": "CC BY-SA 4.0",
        "attribution": "Electronic Dictionary Research and Development Group (EDRDG), JMdict.",
    },
    "tatoeba_manythings_jpn_eng": {
        "title": "Tatoeba Japanese-English sentence pairs via ManyThings",
        "version": "current archive at retrieval time",
        "homepage_url": "https://www.manythings.org/anki/",
        "artifact_url": "https://www.manythings.org/anki/jpn-eng.zip",
        "artifact_name": "jpn-eng.zip",
        "expected_page_text": "Japanese - English",
        "license": "CC BY 2.0 France",
        "attribution": "Each candidate retains the sentence-level attribution supplied by Tatoeba and ManyThings.",
    },
}

EN_STARTERS = {
    "i", "i'm", "i've", "i'd", "we", "we're", "you", "you're", "do", "does",
    "did", "can", "could", "would", "will", "may", "is", "are", "was", "were",
    "what", "where", "when", "why", "how", "who", "please", "thank", "thanks",
    "excuse", "sorry", "let's", "there", "have", "has",
}

JA_STARTERS = {
    "私", "わたし", "僕", "ぼく", "これ", "それ", "あれ", "ここ", "そこ", "どこ",
    "何", "なん", "どう", "すみません", "お願い", "ありがとう", "こんにちは", "もしもし",
    "ちょっと", "この", "その", "あの",
}

JA_ANCHORS = {
    "です", "ます", "ません", "ください", "下さい", "お願い", "すみません", "ありがとう",
    "どこ", "何", "なん", "どう", "いくら", "たい", "思う", "分かる", "わかる", "できる",
    "出来る", "ある", "いる", "大丈夫", "ごめん", "か", "でしょう", "ませんか",
}

JA_N4_MARKERS = (
    "と思", "たこと", "てもいい", "てはいけ", "なければ", "なくても", "かもしれ",
    "ように", "ながら", "んです", "ので", "のに", "ている", "ておく", "ことに",
)

WORD_RE = re.compile(r"[A-Za-z]+(?:['’][A-Za-z]+)?")
SPACE_RE = re.compile(r"\s+")
ID_RE = re.compile(r"#(\d+)")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--refresh", action="store_true")
    parser.add_argument("--offline", action="store_true")
    return parser.parse_args()


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def stable_id(prefix: str, *parts: object) -> str:
    raw = "|".join(str(part) for part in parts)
    return f"{prefix}_{hashlib.sha1(raw.encode('utf-8')).hexdigest()[:14]}"


def fetch_page_text(url: str, expected: str) -> tuple[str, str]:
    last_error: Exception | None = None
    for attempt in range(3):
        try:
            page = Fetcher.get(url, stealthy_headers=True, timeout=60)
            text = SPACE_RE.sub(" ", page.get_all_text()).strip()
            if expected.lower() not in text.lower():
                raise RuntimeError(f"Expected marker {expected!r} not found at {url}")
            return text, sha256_bytes(text.encode("utf-8"))
        except Exception as error:  # network retry boundary
            last_error = error
            time.sleep(attempt + 1)
    raise RuntimeError(f"Failed to verify source page {url}: {last_error}")


def download(url: str, destination: Path, refresh: bool, offline: bool) -> Path:
    if destination.exists() and destination.stat().st_size > 0 and not refresh:
        return destination
    if offline:
        raise RuntimeError(f"Offline build is missing cached artifact: {destination}")

    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix(destination.suffix + ".part")
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    last_error: Exception | None = None

    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=180) as response, temporary.open("wb") as output:
                while chunk := response.read(1024 * 1024):
                    output.write(chunk)
            os.replace(temporary, destination)
            return destination
        except Exception as error:  # network retry boundary
            last_error = error
            temporary.unlink(missing_ok=True)
            time.sleep(attempt + 1)

    raise RuntimeError(f"Failed to download {url}: {last_error}")


def prepare_sources(cache_dir: Path, refresh: bool, offline: bool) -> tuple[dict[str, Path], list[dict]]:
    artifacts: dict[str, Path] = {}
    manifest_sources: list[dict] = []

    for source_id, source in SOURCES.items():
        page_hash = None
        if not offline:
            _, page_hash = fetch_page_text(source["homepage_url"], source["expected_page_text"])
        artifact = download(
            source["artifact_url"],
            cache_dir / source["artifact_name"],
            refresh=refresh,
            offline=offline,
        )
        artifacts[source_id] = artifact
        manifest_sources.append({
            "id": source_id,
            "title": source["title"],
            "version": source["version"],
            "homepage_url": source["homepage_url"],
            "artifact_url": source["artifact_url"],
            "license": source["license"],
            "attribution": source["attribution"],
            "source_page_sha256": page_hash,
            "artifact_sha256": sha256_file(artifact),
            "artifact_size_bytes": artifact.stat().st_size,
        })

    return artifacts, manifest_sources


def load_seed() -> dict:
    return json.loads(SEED_PATH.read_text(encoding="utf-8"))


def seed_vocabulary_maps(seed: dict) -> tuple[dict[tuple[str, str], set[str]], dict[tuple[str, str], str]]:
    scenarios: dict[tuple[str, str], set[str]] = defaultdict(set)
    levels: dict[tuple[str, str], str] = {}
    for item in seed.get("vocabulary_items", []):
        key = (item["language"], item["lemma"].strip().lower())
        scenarios[key].update(item.get("scenario_refs", []))
        levels[key] = item["level"]
    return scenarios, levels


def merge_missing_seed_vocabulary(lexicon: list[dict], seed: dict) -> list[dict]:
    existing = {(item["language"], item["lemma"].strip().lower()) for item in lexicon}
    for item in seed.get("vocabulary_items", []):
        key = (item["language"], item["lemma"].strip().lower())
        if key in existing:
            continue
        lexicon.append({
            "id": stable_id("lex_seed", item["id"]),
            "language": item["language"],
            "lemma": item["lemma"],
            "surface_forms": item.get("surface_forms", [item["lemma"]]),
            "reading": item.get("reading"),
            "part_of_speech": item.get("part_of_speech", "unknown"),
            "meaning": item.get("meaning"),
            "level": item["level"],
            "level_system": "CEFR" if item["language"] == "en" else "JLPT-compatible internal bands",
            "level_status": "project_curated",
            "level_confidence": 0.9,
            "level_basis": "Existing curated project scenario seed",
            "frequency_rank": None,
            "source_refs": ["project_seed_v1"],
            "scenario_refs": item.get("scenario_refs", []),
            "review_status": "curated",
        })
        existing.add(key)
    return lexicon


def read_ngsl(path: Path) -> dict[str, dict]:
    rows: dict[str, dict] = {}
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            lemma = row["Lemma"].strip().lower()
            rows[lemma] = {
                "rank": int(row["SFI Rank"]),
                "sfi": float(row["SFI"]),
                "frequency_per_million": float(row["Adjusted Frequency per Million (U)"]),
            }
    return rows


def read_cefrj(path: Path, ngsl: dict[str, dict], seed_scenarios: dict) -> list[dict]:
    with zipfile.ZipFile(path) as archive:
        workbook_name = next(name for name in archive.namelist() if name.endswith(".xlsx"))
        workbook_bytes = archive.read(workbook_name)
    workbook = openpyxl.load_workbook(io.BytesIO(workbook_bytes), read_only=True, data_only=True)
    sheet = workbook["ALL_sep"]
    items: list[dict] = []
    seen: set[tuple[str, str, str]] = set()

    for row in sheet.iter_rows(min_row=2, values_only=True):
        headword, pos, level, core_1, core_2, threshold = row[:6]
        if level not in {"A1", "A2"} or not isinstance(headword, str):
            continue
        lemma = SPACE_RE.sub(" ", headword.strip())
        if not lemma or len(lemma) > 80:
            continue
        key = (lemma.lower(), str(pos or "unknown"), level)
        if key in seen:
            continue
        seen.add(key)
        stats = ngsl.get(lemma.lower())
        scenario_refs = sorted(seed_scenarios.get(("en", lemma.lower()), set()))
        source_refs = ["cefrj_1_6"] + (["ngsl_1_2"] if stats else [])
        items.append({
            "id": stable_id("lex_en", *key),
            "language": "en",
            "lemma": lemma,
            "surface_forms": [lemma],
            "reading": None,
            "part_of_speech": str(pos or "unknown"),
            "meaning": None,
            "level": level,
            "level_system": "CEFR",
            "level_status": "source_assigned",
            "level_confidence": 0.95,
            "level_basis": "CEFR-J Wordlist 1.6",
            "frequency_rank": stats["rank"] if stats else None,
            "frequency_per_million": stats["frequency_per_million"] if stats else None,
            "source_refs": source_refs,
            "scenario_refs": scenario_refs,
            "semantic_tags": [value for value in (core_1, core_2, threshold) if value],
            "review_status": "source_imported",
        })

    return sorted(items, key=lambda item: (item["level"], item["lemma"].lower(), item["part_of_speech"]))


def english_tokens(text: str) -> list[str]:
    return [match.group(0).lower().replace("’", "'") for match in WORD_RE.finditer(text)]


def japanese_tokens(tokenizer_instance, text: str) -> list[dict]:
    tokens = []
    for token in tokenizer_instance.tokenize(text, tokenizer.Tokenizer.SplitMode.C):
        pos = token.part_of_speech()[0]
        if pos in {"補助記号", "記号", "空白"}:
            continue
        normalized = token.normalized_form() or token.dictionary_form() or token.surface()
        tokens.append({
            "surface": token.surface(),
            "normalized": normalized,
            "reading": token.reading_form() or None,
            "pos": pos,
        })
    return tokens


def add_phrase(
    counter: Counter,
    examples: dict,
    positions: dict,
    key: tuple[str, ...],
    example: dict,
    position: str,
) -> None:
    if len(key) < 2:
        return
    counter[key] += 1
    examples.setdefault(key, example)
    positions[key][position] += 1


def read_parallel_corpus(path: Path) -> dict:
    ja_tokenizer = dictionary.Dictionary().create()
    ja_lemma_counts: Counter = Counter()
    ja_surface_counts: dict[str, Counter] = defaultdict(Counter)
    ja_readings: dict[str, Counter] = defaultdict(Counter)
    en_phrase_counts: Counter = Counter()
    ja_phrase_counts: Counter = Counter()
    en_examples: dict = {}
    ja_examples: dict = {}
    en_positions: dict[tuple[str, ...], Counter] = defaultdict(Counter)
    ja_positions: dict[tuple[str, ...], Counter] = defaultdict(Counter)
    pair_count = 0

    with zipfile.ZipFile(path) as archive, archive.open("jpn.txt") as raw:
        with io.TextIOWrapper(raw, encoding="utf-8") as handle:
            for line in handle:
                parts = line.rstrip("\n").split("\t")
                if len(parts) < 3:
                    continue
                english, japanese, attribution = parts[0], parts[1], parts[2]
                pair_count += 1
                example = {
                    "english": english,
                    "japanese": japanese,
                    "attribution": attribution,
                    "sentence_ids": ID_RE.findall(attribution),
                }

                en_tokens = english_tokens(english)
                if 2 <= len(en_tokens) <= 18 and en_tokens[0] in EN_STARTERS:
                    for length in range(2, min(6, len(en_tokens) - 1) + 1):
                        add_phrase(
                            en_phrase_counts,
                            en_examples,
                            en_positions,
                            tuple(en_tokens[:length]),
                            example,
                            "prefix",
                        )
                    if len(en_tokens) <= 6:
                        add_phrase(
                            en_phrase_counts,
                            en_examples,
                            en_positions,
                            tuple(en_tokens),
                            example,
                            "full",
                        )

                ja_tokens = japanese_tokens(ja_tokenizer, japanese)
                for token in ja_tokens:
                    if token["pos"] in {"助詞", "助動詞", "接頭辞", "接尾辞"}:
                        continue
                    lemma = token["normalized"]
                    ja_lemma_counts[lemma] += 1
                    ja_surface_counts[lemma][token["surface"]] += 1
                    if token["reading"]:
                        ja_readings[lemma][token["reading"]] += 1

                surfaces = [token["surface"] for token in ja_tokens]
                if 2 <= len(surfaces) <= 20:
                    if surfaces[0] in JA_STARTERS:
                        for length in range(2, min(6, len(surfaces) - 1) + 1):
                            add_phrase(
                                ja_phrase_counts,
                                ja_examples,
                                ja_positions,
                                tuple(surfaces[:length]),
                                example,
                                "prefix",
                            )
                    for length in range(2, min(6, len(surfaces) - 1) + 1):
                        suffix = tuple(surfaces[-length:])
                        if JA_ANCHORS.intersection(suffix) or any(anchor in "".join(suffix) for anchor in JA_ANCHORS):
                            add_phrase(
                                ja_phrase_counts,
                                ja_examples,
                                ja_positions,
                                suffix,
                                example,
                                "suffix",
                            )
                    if len(surfaces) <= 8 and (JA_ANCHORS.intersection(surfaces) or surfaces[0] in JA_STARTERS):
                        add_phrase(
                            ja_phrase_counts,
                            ja_examples,
                            ja_positions,
                            tuple(surfaces),
                            example,
                            "full",
                        )

    return {
        "pair_count": pair_count,
        "ja_lemma_counts": ja_lemma_counts,
        "ja_surface_counts": ja_surface_counts,
        "ja_readings": ja_readings,
        "en_phrase_counts": en_phrase_counts,
        "ja_phrase_counts": ja_phrase_counts,
        "en_examples": en_examples,
        "ja_examples": ja_examples,
        "en_positions": en_positions,
        "ja_positions": ja_positions,
    }


def jmdict_priority(tags: list[str]) -> int:
    score = 0
    for tag in tags:
        if tag in {"news1", "ichi1", "spec1", "gai1"}:
            score = max(score, 3000)
        elif tag in {"news2", "ichi2"}:
            score = max(score, 1500)
        elif tag.startswith("nf") and tag[2:].isdigit():
            score = max(score, 1200 - int(tag[2:]) * 20)
    return max(score, 0)


def read_jmdict(path: Path, corpus: dict, seed_scenarios: dict, seed_levels: dict) -> list[dict]:
    counts: Counter = corpus["ja_lemma_counts"]
    surface_counts: dict[str, Counter] = corpus["ja_surface_counts"]
    readings: dict[str, Counter] = corpus["ja_readings"]
    seed_lemmas = {lemma for language, lemma in seed_levels if language == "ja"}
    candidates: list[dict] = []

    with gzip.open(path, "rb") as handle:
        for _, entry in ET.iterparse(handle, events=("end",)):
            if entry.tag != "entry":
                continue
            sequence = entry.findtext("ent_seq")
            kanji = [node.text for node in entry.findall("k_ele/keb") if node.text]
            kana = [node.text for node in entry.findall("r_ele/reb") if node.text]
            forms = list(dict.fromkeys(kanji + kana))
            priorities = [node.text for node in entry.findall("k_ele/ke_pri") + entry.findall("r_ele/re_pri") if node.text]
            priority = jmdict_priority(priorities)
            matched_forms = [(form, counts.get(form, 0)) for form in forms]
            canonical, corpus_count = max(matched_forms, key=lambda pair: pair[1], default=(forms[0] if forms else "", 0))
            seed_match = next((form for form in forms if form.lower() in seed_lemmas), None)
            if seed_match:
                canonical = seed_match
            if not canonical or (corpus_count < 2 and priority <= 0 and not seed_match):
                entry.clear()
                continue

            first_sense = next((sense for sense in entry.findall("sense") if sense.findall("gloss")), None)
            if first_sense is None:
                entry.clear()
                continue
            misc = [node.text or "" for node in first_sense.findall("misc")]
            if any(term in value.lower() for value in misc for term in ("archaic", "obsolete", "surname", "person name")):
                entry.clear()
                continue
            glosses = [node.text for node in first_sense.findall("gloss") if node.text]
            pos = [node.text for node in first_sense.findall("pos") if node.text]
            score = corpus_count * 10 + priority + (100000 if seed_match else 0)
            scenario_refs = sorted({
                scenario
                for form in forms
                for scenario in seed_scenarios.get(("ja", form.lower()), set())
            })
            reading = kana[0] if kana else None
            if canonical in readings and readings[canonical]:
                reading = readings[canonical].most_common(1)[0][0]
            candidates.append({
                "id": stable_id("lex_ja", sequence or canonical),
                "language": "ja",
                "lemma": canonical,
                "surface_forms": forms[:12],
                "reading": reading,
                "part_of_speech": "; ".join(pos[:3]) or "unknown",
                "meaning": "; ".join(glosses[:3]),
                "corpus_count": corpus_count,
                "frequency_rank": None,
                "jmdict_priority_tags": priorities,
                "jmdict_sequence": sequence,
                "source_refs": ["jmdict", "tatoeba_manythings_jpn_eng"] if corpus_count else ["jmdict"],
                "scenario_refs": scenario_refs,
                "review_status": "candidate",
                "_score": score,
                "_seed_level": seed_levels.get(("ja", canonical.lower())),
            })
            entry.clear()

    candidates.sort(key=lambda item: (-item["_score"], -item["corpus_count"], item["lemma"]))
    selected = candidates[:2000]
    for rank, item in enumerate(selected, start=1):
        estimated_level = "N5" if rank <= 800 else "N4"
        seed_level = item.pop("_seed_level")
        item.pop("_score")
        item["frequency_rank"] = rank
        item["level"] = seed_level or estimated_level
        item["level_system"] = "JLPT-compatible internal bands"
        item["level_status"] = "project_seed_anchor" if seed_level else "estimated"
        item["level_confidence"] = 0.9 if seed_level else (0.68 if rank <= 800 else 0.58)
        item["level_basis"] = (
            "Existing curated project seed"
            if seed_level
            else "Tatoeba occurrence frequency combined with JMdict priority; not an official JLPT list"
        )
    return sorted(selected, key=lambda item: (item["level"], item["frequency_rank"], item["lemma"]))


def english_level_lookup(items: list[dict]) -> dict[str, str]:
    lookup: dict[str, str] = {}
    for item in items:
        lemma = item["lemma"].lower()
        current = lookup.get(lemma)
        if current is None or (current == "A2" and item["level"] == "A1"):
            lookup[lemma] = item["level"]
    return lookup


def expression_function(language: str, phrase: str) -> str:
    text = phrase.lower()
    if language == "en":
        rules = [
            (("could you", "can you", "would you", "please"), "request"),
            (("can i", "could i", "may i", "i'd like", "i would like"), "polite_request"),
            (("where", "how do", "which way"), "ask_location_or_method"),
            (("how much", "how many"), "ask_quantity_or_price"),
            (("do you have", "is there", "are there"), "ask_availability"),
            (("i don't understand", "what do you mean", "could you repeat"), "clarification"),
            (("thank", "thanks"), "thanks"),
            (("sorry", "excuse"), "apology_or_attention"),
            (("i think", "i don't think"), "opinion"),
            (("i wonder",), "uncertainty_or_indirect_question"),
            (("i thought", "i used to"), "past_experience_or_belief"),
            (("have you ever",), "ask_experience"),
            (("you should",), "advice"),
            (("i can", "i can't"), "ability"),
            (("i have", "i've got"), "possession_or_experience"),
            (("there is", "there are"), "existence"),
            (("do you", "does he", "does she", "did you", "are you", "is it", "have you"), "general_question"),
            (("i want", "i need", "i like", "i don't like"), "need_or_preference"),
        ]
    else:
        rules = [
            (("ください", "下さい", "お願い"), "request"),
            (("どこ",), "ask_location"),
            (("いくら",), "ask_price"),
            (("すみません", "ごめん"), "apology_or_attention"),
            (("ありがとう",), "thanks"),
            (("と思",), "opinion"),
            (("てもいい",), "ask_or_give_permission"),
            (("てはいけ",), "prohibition"),
            (("たこと",), "experience"),
            (("かもしれ",), "possibility"),
            (("なければ",), "condition_or_obligation"),
            (("ませんか",), "invitation_or_suggestion"),
            (("ですか", "ますか", "ましたか"), "general_question"),
            (("ている", "ています"), "ongoing_state"),
            (("ありません", "ません", "なかった"), "negative_statement"),
            (("あります", "がある"), "existence_or_possession"),
            (("んです", "のです"), "explanation"),
            (("たい",), "desire"),
            (("できますか", "出来ますか"), "ask_ability_or_availability"),
            (("分かりません", "わかりません"), "clarification"),
        ]
    for markers, function in rules:
        if any(marker in text for marker in markers):
            return function
    return "conversation_frame"


def expanded_english_words(tokens: tuple[str, ...]) -> list[str]:
    mapping = {
        "i'm": ["i", "be"], "you're": ["you", "be"], "we're": ["we", "be"],
        "they're": ["they", "be"], "i've": ["i", "have"], "we've": ["we", "have"],
        "don't": ["do", "not"], "doesn't": ["do", "not"], "didn't": ["do", "not"],
        "can't": ["can", "not"], "couldn't": ["could", "not"], "wouldn't": ["would", "not"],
        "won't": ["will", "not"], "isn't": ["be", "not"], "aren't": ["be", "not"],
        "let's": ["let", "us"], "i'd": ["i", "would"], "you'd": ["you", "would"],
    }
    words = []
    for token in tokens:
        words.extend(mapping.get(token, [token]))
    return words


def build_english_expressions(corpus: dict, level_lookup: dict[str, str]) -> list[dict]:
    candidates = []
    for phrase_tokens, count in corpus["en_phrase_counts"].items():
        if count < 8 or phrase_tokens[0] not in EN_STARTERS:
            continue
        expanded = expanded_english_words(phrase_tokens)
        levels = [level_lookup.get(word) for word in expanded]
        if any(level is None for level in levels):
            continue
        level = "A2" if "A2" in levels else "A1"
        raw_phrase = " ".join(phrase_tokens)
        position = corpus["en_positions"][phrase_tokens].most_common(1)[0][0]
        phrase = f"{raw_phrase} …" if position == "prefix" else raw_phrase
        example = corpus["en_examples"][phrase_tokens]
        candidates.append({
            "id": stable_id("expr_en", raw_phrase, position),
            "language": "en",
            "text": phrase,
            "level": level,
            "level_system": "CEFR",
            "level_status": "source_derived",
            "level_confidence": 0.72,
            "level_basis": "Highest CEFR-J level among component words",
            "function": expression_function("en", phrase),
            "pattern_position": position,
            "corpus_count": count,
            "example_sentence": example["english"],
            "example_translation": example["japanese"],
            "source_sentence_ids": example["sentence_ids"],
            "attribution": example["attribution"],
            "source_refs": ["tatoeba_manythings_jpn_eng", "cefrj_1_6"],
            "review_status": "candidate",
            "_score": count * (1 + len(phrase_tokens) * 0.25),
        })

    selected = []
    for level in ("A1", "A2"):
        level_items = sorted(
            (item for item in candidates if item["level"] == level),
            key=lambda item: (-item["_score"], -item["corpus_count"], item["text"]),
        )[:125]
        selected.extend(level_items)
    for item in selected:
        item.pop("_score")
    return sorted(selected, key=lambda item: (item["level"], -item["corpus_count"], item["text"]))


def build_japanese_expressions(corpus: dict) -> list[dict]:
    candidates = []
    excluded_fragments = {"んか", "たか", "どうし", "のか", "なの", "のです", "んです"}
    for phrase_tokens, count in corpus["ja_phrase_counts"].items():
        raw_phrase = "".join(phrase_tokens)
        if (
            count < 8
            or len(raw_phrase) < 2
            or raw_phrase in excluded_fragments
            or not any(anchor in raw_phrase for anchor in JA_ANCHORS)
        ):
            continue
        position = corpus["ja_positions"][phrase_tokens].most_common(1)[0][0]
        phrase = f"…{raw_phrase}" if position == "suffix" else (f"{raw_phrase}…" if position == "prefix" else raw_phrase)
        level = "N4" if any(marker in raw_phrase for marker in JA_N4_MARKERS) else "N5"
        example = corpus["ja_examples"][phrase_tokens]
        candidates.append({
            "id": stable_id("expr_ja", raw_phrase, position),
            "language": "ja",
            "text": phrase,
            "level": level,
            "level_system": "JLPT-compatible internal bands",
            "level_status": "estimated",
            "level_confidence": 0.55,
            "level_basis": "Corpus frequency plus explicit beginner grammar markers; not an official JLPT list",
            "function": expression_function("ja", raw_phrase),
            "pattern_position": position,
            "corpus_count": count,
            "example_sentence": example["japanese"],
            "example_translation": example["english"],
            "source_sentence_ids": example["sentence_ids"],
            "attribution": example["attribution"],
            "source_refs": ["tatoeba_manythings_jpn_eng"],
            "review_status": "candidate",
            "_score": count * (1 + len(phrase_tokens) * 0.25),
        })

    selected = []
    for level in ("N5", "N4"):
        level_items = sorted(
            (item for item in candidates if item["level"] == level),
            key=lambda item: (-item["_score"], -item["corpus_count"], item["text"]),
        )[:125]
        selected.extend(level_items)
    for item in selected:
        item.pop("_score")
    return sorted(selected, key=lambda item: (item["level"], -item["corpus_count"], item["text"]))


def count_by(items: list[dict], field: str) -> dict[str, int]:
    return dict(sorted(Counter(item[field] for item in items).items()))


def build_coverage_report(seed: dict, lexicon: list[dict], expressions: list[dict], pair_count: int) -> dict:
    catalog_keys = {(item["language"], item["lemma"].lower()) for item in lexicon}
    seed_items = seed.get("vocabulary_items", [])
    matched = [
        item["id"] for item in seed_items
        if (item["language"], item["lemma"].lower()) in catalog_keys
    ]
    return {
        "version": PIPELINE_VERSION,
        "parallel_sentence_pairs_processed": pair_count,
        "lexicon_total": len(lexicon),
        "lexicon_by_language": count_by(lexicon, "language"),
        "lexicon_by_level": count_by(lexicon, "level"),
        "expression_total": len(expressions),
        "expressions_by_language": count_by(expressions, "language"),
        "expressions_by_level": count_by(expressions, "level"),
        "expressions_by_function": count_by(expressions, "function"),
        "project_seed_vocabulary": {
            "total": len(seed_items),
            "matched": len(matched),
            "matched_ids": sorted(matched),
        },
        "warnings": [
            "Japanese N5/N4 bands are internal estimates, not official JLPT vocabulary lists.",
            "Expression records are corpus-mined candidates and require pedagogical review before promotion to seed content.",
            "Tatoeba-derived records must retain sentence-level attribution when redistributed.",
        ],
    }


def write_json(path: Path, value: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    args = parse_args()
    artifacts, manifest_sources = prepare_sources(args.cache_dir, args.refresh, args.offline)
    seed = load_seed()
    seed_scenarios, seed_levels = seed_vocabulary_maps(seed)
    ngsl = read_ngsl(artifacts["ngsl_1_2"])
    english_lexicon = read_cefrj(artifacts["cefrj_1_6"], ngsl, seed_scenarios)
    corpus = read_parallel_corpus(artifacts["tatoeba_manythings_jpn_eng"])
    japanese_lexicon = read_jmdict(
        artifacts["jmdict"], corpus, seed_scenarios, seed_levels
    )
    lexicon = merge_missing_seed_vocabulary(english_lexicon + japanese_lexicon, seed)
    expressions = build_english_expressions(corpus, english_level_lookup(english_lexicon))
    expressions.extend(build_japanese_expressions(corpus))

    generated_at = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    manifest_sources.append({
        "id": "project_seed_v1",
        "title": "Curated scenario seed content",
        "version": seed.get("version", "seed-content-v1"),
        "homepage_url": "data/language-learning/seed-content-v1.json",
        "artifact_url": "data/language-learning/seed-content-v1.json",
        "license": "Project-owned content; repository licence applies",
        "attribution": "IELTS-Speaking-AI scenario language learning seed.",
        "source_page_sha256": None,
        "artifact_sha256": sha256_file(SEED_PATH),
        "artifact_size_bytes": SEED_PATH.stat().st_size,
    })
    manifest = {
        "version": PIPELINE_VERSION,
        "generated_at": generated_at,
        "sources": manifest_sources,
        "licensing_notes": [
            "Keep source attribution when redistributing generated assets.",
            "NGSL and JMdict are ShareAlike sources; review combined-work obligations before production distribution.",
            "Tatoeba examples keep sentence IDs and contributor attribution in each expression candidate.",
        ],
    }
    lexicon_asset = {
        "version": PIPELINE_VERSION,
        "generated_at": generated_at,
        "items": lexicon,
    }
    expression_asset = {
        "version": PIPELINE_VERSION,
        "generated_at": generated_at,
        "items": expressions,
    }
    report = build_coverage_report(seed, lexicon, expressions, corpus["pair_count"])
    report["generated_at"] = generated_at

    write_json(args.output_dir / "source-manifest-v1.json", manifest)
    write_json(args.output_dir / "graded-lexicon-v1.json", lexicon_asset)
    write_json(args.output_dir / "expression-candidates-v1.json", expression_asset)
    write_json(args.output_dir / "coverage-report-v1.json", report)

    print(
        "language corpus built - "
        f"{len(lexicon)} lexical items, {len(expressions)} expression candidates, "
        f"{corpus['pair_count']} aligned sentences processed"
    )


if __name__ == "__main__":
    main()
