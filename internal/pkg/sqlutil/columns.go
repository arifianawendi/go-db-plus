package sqlutil

import "fmt"

// DeduplicateColumnNames returns a slice of unique column names preserving order.
// Duplicate names receive a numeric suffix (_2, _3, ...), and empty names default to "column".
func DeduplicateColumnNames(names []string) []string {
	out := make([]string, len(names))
	used := make(map[string]bool, len(names))
	counts := make(map[string]int, len(names))

	for i, raw := range names {
		base := raw
		if base == "" {
			base = "column"
		}

		counts[base]++
		candidate := base
		if used[candidate] {
			n := counts[base]
			if n < 2 {
				n = 2
			}
			for {
				candidate = fmt.Sprintf("%s_%d", base, n)
				if !used[candidate] {
					break
				}
				n++
			}
			counts[base] = n
		}

		used[candidate] = true
		out[i] = candidate
	}

	return out
}
