package Sharpurs_FfiSupport

import (
	"fmt"
	"regexp"
	"strings"
)

type declaration struct {
	nativeName    string
	parameterText string
}

type callShape struct {
	exportName string
	target     string
	arity      int
	convention string
}

var (
	reModuleHeader = regexp.MustCompile(`(?m)^module\s+[\p{L}\p{M}\p{N}_'.]+\s*`)
	reParenGroup   = regexp.MustCompile(`\([^)]+\)`)
	reColonRest    = regexp.MustCompile(`:.*`)
	reSpaces       = regexp.MustCompile(`\s+`)
)

func prepareFsharpSource(targetModule, content string) (string, string) {
	loc := reModuleHeader.FindStringIndex(content)
	body := content
	if loc != nil {
		body = content[:loc[0]] + content[loc[1]:]
	}
	lines := strings.Split(body, "\n")
	for i, line := range lines {
		lines[i] = "    " + line
	}
	return targetModule, "module " + targetModule + " =\n" + strings.Join(lines, "\n")
}

func recognizeFsharp(content, foreignName string) *declaration {
	esc := regexp.QuoteMeta(foreignName)
	// Match ^\s*let\s+(?:rec\s+)?(?:``)?<name>(?:``)?(?=$|[\s(=])([^=]*)= without lookahead.
	pattern := `(?m)^\s*let\s+(?:rec\s+)?(?:` + "``" + `)?` + esc + `(?:` + "``" + `)?(?:=|\s([^=]*)=|(\([^=]*)=)`
	re, err := regexp.Compile(pattern)
	if err != nil {
		return nil
	}
	m := re.FindStringSubmatch(content)
	if m == nil {
		return nil
	}
	paramText := m[1]
	if m[2] != "" {
		paramText = m[2]
	}
	return &declaration{
		nativeName:    foreignName,
		parameterText: strings.TrimSpace(paramText),
	}
}

func recognizeCsharp(content, foreignName string) *declaration {
	esc := regexp.QuoteMeta(foreignName)
	pattern := `(?im)public\s+static\s+(?:[\w\[\]<>]+(?:\s*\?)?\s+)?@?(` + esc + `)\s*\((.*?)\)`
	re, err := regexp.Compile(pattern)
	if err != nil {
		return nil
	}
	m := re.FindStringSubmatch(content)
	if m == nil {
		return nil
	}
	return &declaration{
		nativeName:    m[1],
		parameterText: strings.TrimSpace(m[2]),
	}
}

func fsharpArity(decl *declaration) int {
	if decl == nil {
		return 0
	}
	params := strings.TrimSpace(reParenGroup.ReplaceAllString(decl.parameterText, "arg"))
	params = strings.TrimSpace(reColonRest.ReplaceAllString(params, ""))
	if params == "" {
		return 0
	}
	return len(reSpaces.Split(params, -1))
}

func csharpArity(decl *declaration) int {
	if decl == nil || decl.parameterText == "" {
		return 0
	}
	return len(strings.Split(decl.parameterText, ","))
}

func renderWrapper(call callShape) string {
	args := make([]string, call.arity)
	for i := 0; i < call.arity; i++ {
		args[i] = fmt.Sprintf("arg%d", i)
	}
	var invocation string
	if call.convention == "curried" {
		var b strings.Builder
		b.WriteString(call.target)
		for _, a := range args {
			b.WriteString(" (unbox ")
			b.WriteString(a)
			b.WriteByte(')')
		}
		invocation = b.String()
	} else {
		unboxed := make([]string, len(args))
		for i, a := range args {
			unboxed[i] = "unbox " + a
		}
		invocation = call.target + "(" + strings.Join(unboxed, ", ") + ")"
	}
	var closures strings.Builder
	for _, a := range args {
		closures.WriteString("box (fun (")
		closures.WriteString(a)
		closures.WriteString(": obj) -> ")
	}
	return "let " + call.exportName + " = " + closures.String() + "box (" + invocation + ")" + strings.Repeat(")", call.arity)
}

func AppendFfiWrappersImpl(publicName func(string) string, targetModule string, requiredForeigns []string, content string) string {
	mod, prepared := prepareFsharpSource(targetModule, content)
	wrappers := make([]string, len(requiredForeigns))
	for i, name := range requiredForeigns {
		decl := recognizeFsharp(prepared, name)
		wrappers[i] = renderWrapper(callShape{
			exportName: publicName(name),
			target:     mod + ".``" + name + "``",
			arity:      fsharpArity(decl),
			convention: "curried",
		})
	}
	return prepared + "\n\n" + strings.Join(wrappers, "\n") + "\n"
}

func AppendCsFfiWrappersImpl(publicName func(string) string, nativeMember func(string) string, moduleName string, requiredForeigns []string, content string) string {
	wrappers := make([]string, len(requiredForeigns))
	for i, name := range requiredForeigns {
		decl := recognizeCsharp(content, name)
		native := name
		if decl != nil {
			native = decl.nativeName
		}
		wrappers[i] = renderWrapper(callShape{
			exportName: publicName(name),
			target:     moduleName + ".FFI." + nativeMember(native),
			arity:      csharpArity(decl),
			convention: "method",
		})
	}
	return strings.Join(wrappers, "\n") + "\n"
}
