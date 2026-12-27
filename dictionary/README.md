# No Q word list

The game uses American English from [ESDB revision 92f7c7b](https://github.com/en-wl/wordlist/tree/92f7c7b7943e0f51d29a267cb5f402d5ed78f28b). This is a spelling list. It can give different answers from a tournament lexicon.

[esdb-us-70.txt](esdb-us-70.txt) holds 114,643 entries. Both the browser and the Worker receive the same list with its attribution header. Keep the [copyright, permission and COCA notices](../docs/ESDB-NOTICE.txt) with copies and supporting documentation. These are the notices before the first separator in the [upstream terms](https://github.com/en-wl/wordlist/blob/92f7c7b7943e0f51d29a267cb5f402d5ed78f28b/Copyright) for a plain US list of size 70. No Australian spelling, affix file or database is distributed.

## Reproduce the file

Normal builds use the checked-in list and need no dictionary server or credentials. To audit it, run the following in Bash from the No Q root with Git, Make, Python 3 and SQLite available. The upstream extraction selects US size 70, variant level 1 and the default and hacker categories. It excludes abbreviations. Keep only plain lowercase ASCII entries of three through twelve letters before uppercasing.

```bash
set -eo pipefail
export LC_ALL=C PYTHONUTF8=1
work=$(mktemp -d)
git clone https://github.com/en-wl/wordlist.git "$work/esdb"
(
  cd "$work/esdb"
  git checkout --detach 92f7c7b7943e0f51d29a267cb5f402d5ed78f28b
  make
  ./scowl word-list 70 A 1 --categories hacker --wo-poses abbr |
    grep -E '^[a-z]{3,12}$' | tr a-z A-Z | sort -u > "$work/words"
)
sed '/^===$/,$d' "$work/esdb/Copyright" | sed '$d' > "$work/notice"
cmp "$work/notice" docs/ESDB-NOTICE.txt
{
  sed -e 's/^/# /' -e 's/^# $/#/' "$work/notice"
  echo
  cat "$work/words"
} > "$work/wordlist.txt"
cmp "$work/wordlist.txt" dictionary/esdb-us-70.txt
```

The SHA-256 of the complete file is `b917b966e8d286aa8a9f7fcace106f5a2b46d7094bb8e8a38bb3f45e64a1e056`. For a future update, review licensing and changed words before updating the notice, list, digest, expected count and tests together. Recheck existing challenges and queued saves before a change in accepted vocabulary.
