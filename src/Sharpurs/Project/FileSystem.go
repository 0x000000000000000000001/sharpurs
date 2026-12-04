package Sharpurs_Project_FileSystem

import (
	"errors"
	"fmt"
	"os"
	"strings"
	"syscall"
)

func HasErrorCode(code string, err error) bool {
	if err == nil {
		return false
	}
	switch code {
	case "ENOENT":
		return errors.Is(err, os.ErrNotExist) || errors.Is(err, syscall.ENOENT) || strings.Contains(err.Error(), "no such file or directory") || strings.Contains(err.Error(), "ENOENT")
	case "EEXIST":
		return errors.Is(err, os.ErrExist) || errors.Is(err, syscall.EEXIST) || strings.Contains(err.Error(), "file exists") || strings.Contains(err.Error(), "EEXIST")
	case "ENOTDIR":
		return errors.Is(err, syscall.ENOTDIR) || strings.Contains(err.Error(), "not a directory") || strings.Contains(err.Error(), "ENOTDIR")
	case "EISDIR":
		return errors.Is(err, syscall.EISDIR) || strings.Contains(err.Error(), "is a directory") || strings.Contains(err.Error(), "EISDIR")
	case "EACCES":
		return errors.Is(err, os.ErrPermission) || errors.Is(err, syscall.EACCES)
	default:
		return strings.Contains(err.Error(), code)
	}
}

func PathError(path string, cause error) error {
	if cause == nil {
		return fmt.Errorf("Sharpurs project '%s'", path)
	}
	return fmt.Errorf("Sharpurs project '%s': %w", path, cause)
}
