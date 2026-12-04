package Sharpurs_FsAst

import (
	"encoding/json"
	"fmt"
	"strings"
	"unicode/utf16"
	"unicode/utf8"
)

type PatternStringResult struct {
	Code  string
	Utf16 bool
}

func utf16CodeUnits(s string) ([]uint16, bool) {
	var units []uint16
	hasLoneSurrogate := false
	for i := 0; i < len(s); {
		r, size := utf8.DecodeRuneInString(s[i:])
		if r == utf8.RuneError && size == 1 {
			// Check for WTF-8 / raw surrogate bytes if any; otherwise preserve replacement
			units = append(units, uint16(r))
			i++
			continue
		}
		if r >= 0xD800 && r <= 0xDFFF {
			hasLoneSurrogate = true
			units = append(units, uint16(r))
		} else if r > 0xFFFF {
			r1, r2 := utf16.EncodeRune(r)
			units = append(units, uint16(r1), uint16(r2))
		} else {
			units = append(units, uint16(r))
		}
		i += size
	}
	return units, hasLoneSurrogate
}

func jsonStringLiteral(s string) string {
	var buf strings.Builder
	buf.WriteByte('"')
	for _, r := range s {
		switch r {
		case '"':
			buf.WriteString(`\"`)
		case '\\':
			buf.WriteString(`\\`)
		case '\b':
			buf.WriteString(`\b`)
		case '\f':
			buf.WriteString(`\f`)
		case '\n':
			buf.WriteString(`\n`)
		case '\r':
			buf.WriteString(`\r`)
		case '\t':
			buf.WriteString(`\t`)
		default:
			if r < 0x20 {
				fmt.Fprintf(&buf, `\u%04x`, r)
			} else {
				buf.WriteRune(r)
			}
		}
	}
	buf.WriteByte('"')
	return buf.String()
}

func EscapeString(s string) string {
	units, hasLone := utf16CodeUnits(s)
	if !hasLone {
		return jsonStringLiteral(s)
	}
	var parts []string
	for _, c := range units {
		parts = append(parts, fmt.Sprintf("char %d", c))
	}
	return "(new System.String([| " + strings.Join(parts, "; ") + " |]))"
}

func PatternString(s string) PatternStringResult {
	units, hasLone := utf16CodeUnits(s)
	if !hasLone {
		return PatternStringResult{Utf16: false, Code: jsonStringLiteral(s)}
	}
	var hexBuf strings.Builder
	for _, u := range units {
		fmt.Fprintf(&hexBuf, "%04x", u)
	}
	encoded, _ := json.Marshal(hexBuf.String())
	return PatternStringResult{Utf16: true, Code: string(encoded)}
}
