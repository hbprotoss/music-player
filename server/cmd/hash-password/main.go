package main

import (
	"fmt"
	"os"

	"github.com/hbprotoss/music-player/server/internal/auth"
)

func main() {
	const usage = "用法: npm run hash-password -- <密码>（长度 8–128）"

	args := os.Args[1:]
	if len(args) > 0 && args[0] == "--" {
		args = args[1:]
	}
	if len(args) == 0 {
		fmt.Fprintln(os.Stderr, usage)
		os.Exit(1)
	}
	password := args[0]
	if err := auth.ValidatePassword(password); err != "" {
		fmt.Fprintln(os.Stderr, err)
		fmt.Fprintln(os.Stderr, usage)
		os.Exit(1)
	}
	hash, err := auth.HashPassword(password)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Println(hash)
}
