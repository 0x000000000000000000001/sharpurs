package Sharpurs_Printer_Layout

import "strings"

var (
	RecStart  = "\u0001"
	RecIndent = "\u0002"
	RecEnd    = "\u0003"
)

func NormalizeRecIndent(text string) string {
	var out strings.Builder
	out.Grow(len(text))
	column := 0
	var enclosing []int
	for _, r := range text {
		switch r {
		case '\u0001':
			enclosing = append(enclosing, column)
		case '\u0003':
			if len(enclosing) > 0 {
				enclosing = enclosing[:len(enclosing)-1]
			}
		case '\u0002':
			base := column
			if len(enclosing) > 0 {
				base = enclosing[len(enclosing)-1]
			}
			n := base + 2
			for i := 0; i < n; i++ {
				out.WriteByte(' ')
			}
			column += n
		default:
			out.WriteRune(r)
			if r == '\n' {
				column = 0
			} else if r > 0xFFFF {
				// Match JS string .length (UTF-16 code units)
				column += 2
			} else {
				column++
			}
		}
	}
	return out.String()
}
