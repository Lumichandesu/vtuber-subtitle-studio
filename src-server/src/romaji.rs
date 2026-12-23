//! Kana to Hepburn romaji. Kanji cannot be read without a dictionary, so a few common words are
//! listed whole and any other kanji is left as written.

const WORDS: [(&str, &str); 8] = [
    ("こんにちは", "konnichiwa"), ("こんばんは", "konbanwa"), ("皆さん", "Minasan"), ("皆", "Mina"),
    ("聞こえてますか", "kikoetemasu ka"), ("お疲れ様", "Otsukaresama"), ("配信", "haishin"), ("助けて", "Tasukete"),
];

#[rustfmt::skip]
fn pair(a: char, b: char) -> Option<&'static str> {
    Some(match (a, b) {
        ('き','ゃ') => "kya", ('き','ゅ') => "kyu", ('き','ょ') => "kyo", ('し','ゃ') => "sha", ('し','ゅ') => "shu", ('し','ょ') => "sho", ('し','ぇ') => "she",
        ('ち','ゃ') => "cha", ('ち','ゅ') => "chu", ('ち','ょ') => "cho", ('ち','ぇ') => "che", ('に','ゃ') => "nya", ('に','ゅ') => "nyu", ('に','ょ') => "nyo",
        ('ひ','ゃ') => "hya", ('ひ','ゅ') => "hyu", ('ひ','ょ') => "hyo", ('み','ゃ') => "mya", ('み','ゅ') => "myu", ('み','ょ') => "myo",
        ('り','ゃ') => "rya", ('り','ゅ') => "ryu", ('り','ょ') => "ryo", ('ぎ','ゃ') => "gya", ('ぎ','ゅ') => "gyu", ('ぎ','ょ') => "gyo",
        ('じ','ゃ') => "ja", ('じ','ゅ') => "ju", ('じ','ょ') => "jo", ('じ','ぇ') => "je", ('び','ゃ') => "bya", ('び','ゅ') => "byu", ('び','ょ') => "byo",
        ('ぴ','ゃ') => "pya", ('ぴ','ゅ') => "pyu", ('ぴ','ょ') => "pyo", ('ふ','ぁ') => "fa", ('ふ','ぃ') => "fi", ('ふ','ぇ') => "fe", ('ふ','ぉ') => "fo",
        ('て','ぃ') => "ti", ('で','ぃ') => "di", ('う','ぃ') => "wi", ('う','ぇ') => "we", ('う','ぉ') => "wo", ('ゔ','ぁ') => "va", ('ゔ','ぃ') => "vi", ('ゔ','ぇ') => "ve", ('ゔ','ぉ') => "vo",
        _ => return None,
    })
}

#[rustfmt::skip]
fn single(c: char) -> Option<&'static str> {
    Some(match c {
        'あ' => "a", 'い' => "i", 'う' => "u", 'え' => "e", 'お' => "o", 'か' => "ka", 'き' => "ki", 'く' => "ku", 'け' => "ke", 'こ' => "ko",
        'さ' => "sa", 'し' => "shi", 'す' => "su", 'せ' => "se", 'そ' => "so", 'た' => "ta", 'ち' => "chi", 'つ' => "tsu", 'て' => "te", 'と' => "to",
        'な' => "na", 'に' => "ni", 'ぬ' => "nu", 'ね' => "ne", 'の' => "no", 'は' => "ha", 'ひ' => "hi", 'ふ' => "fu", 'へ' => "he", 'ほ' => "ho",
        'ま' => "ma", 'み' => "mi", 'む' => "mu", 'め' => "me", 'も' => "mo", 'や' => "ya", 'ゆ' => "yu", 'よ' => "yo",
        'ら' => "ra", 'り' => "ri", 'る' => "ru", 'れ' => "re", 'ろ' => "ro", 'わ' => "wa", 'ゐ' => "i", 'ゑ' => "e", 'を' => "wo", 'ん' => "n",
        'が' => "ga", 'ぎ' => "gi", 'ぐ' => "gu", 'げ' => "ge", 'ご' => "go", 'ざ' => "za", 'じ' => "ji", 'ず' => "zu", 'ぜ' => "ze", 'ぞ' => "zo",
        'だ' => "da", 'ぢ' => "ji", 'づ' => "zu", 'で' => "de", 'ど' => "do", 'ば' => "ba", 'び' => "bi", 'ぶ' => "bu", 'べ' => "be", 'ぼ' => "bo",
        'ぱ' => "pa", 'ぴ' => "pi", 'ぷ' => "pu", 'ぺ' => "pe", 'ぽ' => "po", 'ゔ' => "vu",
        'ぁ' => "a", 'ぃ' => "i", 'ぅ' => "u", 'ぇ' => "e", 'ぉ' => "o", 'ゃ' => "ya", 'ゅ' => "yu", 'ょ' => "yo", 'ゎ' => "wa",
        '、' => ", ", '。' => ". ", '！' => "!", '？' => "?", '　' => " ", '「' | '」' => "\"",
        _ => return None,
    })
}

const VOWELS: &str = "aeiou";

/// Katakana to hiragana, so one table serves both scripts.
fn hiragana(c: char) -> char {
    if ('ァ'..='ヶ').contains(&c) { char::from_u32(c as u32 - 0x60).unwrap_or(c) } else { c }
}

pub fn to_romaji(input: &str) -> String {
    let mut text = input.to_string();
    for (word, romaji) in WORDS {
        if text.contains(word) {
            text = text.replace(word, &format!(" {romaji} "));
        }
    }
    let chars: Vec<char> = text.chars().map(hiragana).collect();

    let mut out = String::new();
    let (mut geminate, mut after_n) = (false, false);
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        let mut own = [0u8; 4];
        let syllable: &str = if let Some(two) = chars.get(i + 1).and_then(|n| pair(c, *n)) {
            i += 1;
            two
        } else if c == 'っ' {
            geminate = true;
            i += 1;
            continue;
        } else if c == 'ー' {
            // Long vowel mark: repeat the last vowel (ラーメン -> raamen).
            if let Some(last) = out.chars().last().filter(|l| VOWELS.contains(*l)) {
                out.push(last);
            }
            i += 1;
            continue;
        } else {
            single(c).unwrap_or_else(|| c.encode_utf8(&mut own))
        };
        i += 1;
        let first = syllable.chars().next().unwrap_or(' ');
        if geminate {
            geminate = false;
            if first.is_ascii_lowercase() && !VOWELS.contains(first) {
                out.push(if syllable.starts_with("ch") { 't' } else { first });
            }
        }
        // ん before a vowel or y is written n' so that きんえん is not read as きねん.
        if after_n && "aeiouy".contains(first) {
            out.push('\'');
        }
        after_n = c == 'ん';
        out.push_str(syllable);
    }

    // One space between words, none before a mark.
    let mut tidy = String::with_capacity(out.len());
    for c in out.chars() {
        if tidy.ends_with(' ') && (c == ' ' || ",.!?".contains(c)) {
            if c == ' ' {
                continue;
            }
            tidy.pop();
        }
        tidy.push(c);
    }
    tidy.trim().to_string()
}

#[cfg(test)]
mod tests {
    #[test]
    fn reads_kana() {
        for (kana, romaji) in [
            ("でも", "demo"), ("ちょっと", "chotto"), ("しゃしん", "shashin"), ("ラーメン", "raamen"), ("がっこう", "gakkou"),
            ("きんえん", "kin'en"), ("こんにちは", "konnichiwa"), ("皆、聞こえてますか？", "Mina, kikoetemasu ka?"),
        ] {
            assert_eq!(super::to_romaji(kana), romaji);
        }
    }
}
