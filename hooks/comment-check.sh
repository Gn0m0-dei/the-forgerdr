#!/usr/bin/env bash
# Finds the comments that break the comment rule of rules/standards.md where plain text rules can tell: one that
# repeats the names in the code below it, and commented-out code. They are candidates for a reader to judge, so it
# exits 0 even when it finds some. Files of other languages, unreadable, binary or not UTF-8 are skipped.
# Usage: comment-check.sh
#   PostToolUse for Write, Edit and MultiEdit: reads the hook JSON on stdin and tells the agent of the comments the
#   edit added that break the rule and of a comment it left above code it changed. Prints nothing when it cannot
#   tell (bad JSON, a missing file, another tool, git not installed).
#        comment-check.sh --all <file>...
#   prints "<path>:<line>: <reason>: <comment>" for each candidate in the whole files.
set -euo pipefail

detect() {
  perl -CSA -MMIME::Base64 -MFile::Basename=dirname,basename -e '
  use strict; use warnings; use utf8;
  my %limit = (share => 0.8, words => 2, letters => 3, cut => 80, notices => 5);
  my %syntax;
  $syntax{$_} = { line => "#" } for qw(sh bash py rb yaml yml toml);
  # /// and //! open C#, Rust and Swift doc comments and --- Lua language server annotations: tools read them.
  $syntax{$_} = { line => "//", block => 1, doc => qr{^//[/!]} } for qw(js mjs cjs ts mts cts jsx tsx java kt cs rs swift c h cpp);
  # Go and golangci-lint read //go:, //export, //line and //nolint only with no space after the slashes.
  $syntax{go} = { line => "//", block => 1, godoc => 1, directive => qr{^//(?:go:\w|export\s|line\s|nolint\b)} };
  $syntax{lua} = { line => "--", doc => qr/^---/ };
  $syntax{sql} = { line => "--" };
  $syntax{$_} = { block => 1 } for qw(css scss less);
  my %stop = map { $_ => 1 } qw(the and for with this that from into when then its are was but not all any one our you has have been call calls);
  my $exempt = qr/^(?:eslint-disable|biome-ignore|\@ts-|shellcheck\b|noqa\b|prettier-ignore|pragma\b|(?:c8|v8|istanbul) ignore\b|SPDX|Copyright\b|forge:)/i;

  # camelCase and PascalCase boundaries, HTMLParser read as HTML and Parser; snake and kebab case split on the way in.
  my $parts = sub { map { lc } map { split /(?<=[a-z\d])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/ } $_[0] =~ /([\p{L}\d]+)/g };
  my $trim = sub { (my $line = $_[0]) =~ s/^\s+|\s+\z//g; $line };
  my $reason = sub {
    my ($text, $code) = @_;
    # Prose puts a space before its parentheses, a call does not; a control statement is the exception. After an
    # assignment, prose puts words side by side, code joins them with operators, parentheses or dots.
    return "commented-out code"
      if ($text =~ /[;{}]\z/ && $text =~ /=|\w\(|^(?:if|for|while|switch|catch)\s*\(/)
      || $text =~ /^[\w\$.]+\(.*\);?\z/
      || $text =~ /^[\w\$.\[\]]+\s*[-+*\/]?=(?!.*\w\s+\w)\s*\S/;
    my %named = map { $_ => 1 } $parts->($code);
    my @words = grep { length >= $limit{letters} && /^\p{L}+\z/ && !$stop{$_} } $parts->($text);
    my $hits = grep { $named{$_} } @words;
    return @words >= $limit{words} && $hits >= $limit{share} * @words ? "repeats the code below" : undef;
  };

  my $load = sub {
    my ($path) = @_;
    my ($ext) = $path =~ /\.(\w+)\z/;
    my $syntax = defined $ext && $syntax{lc $ext} or return;
    -f $path or return;
    open my $in, "<:raw", $path or return;
    my $content = do { local $/; <$in> };
    close $in;
    return if !defined $content || index($content, "\0") >= 0 || !utf8::decode($content);
    return ($syntax, $content);
  };
  my $scan = sub {
    my ($syntax, $content) = @_;
    my $marker = $syntax->{line};
    my ($number, $block, $leading, @pending) = (0, undef, 1);
    my @found;
    for my $raw (split /\n/, $content) {
      $number++;
      my $line = $trim->($raw);
      my ($kind, $body, $boxed) = ("code", $line, 0);
      if ($block) {
        ($kind, $boxed) = ($block, 1);
        $block = undef if $line =~ m{\*/};
      } elsif ($line eq "") {
        $kind = "blank";
      } elsif ($number == 1 && $line =~ /^#!/) {
        next;
      } elsif ($syntax->{block} && $line =~ m{^/\*(\*(?!/))?}) {
        # /** opens a JSDoc or Javadoc block, which tools read; /**/ is an empty plain one.
        ($kind, $boxed) = ($1 ? "doc" : "comment", 1);
        if ($line =~ m{\*/(.*)}) { $kind = "code" if $1 =~ /\S/ } else { $block = $kind }
      } elsif (defined $marker && $line =~ /^\Q$marker\E/) {
        $kind = $syntax->{doc} && $line =~ $syntax->{doc} ? "doc" : "comment";
        $body =~ s/^[\Q$marker\E]+//;
      }
      $body =~ s{\*/.*|^/?\*+(?!/)}{}g if $boxed;
      $body = $trim->($body);
      # The leading block is the file header: it says what the file is, not what the line below it does.
      $kind = "header" if $kind eq "comment" && $leading;
      $leading = 0 if $kind eq "blank" || $kind eq "code";

      if ($kind eq "comment") {
        push @pending, { line => $number, text => $body }
          unless $body =~ $exempt || $syntax->{directive} && $line =~ $syntax->{directive};
      } elsif ($kind eq "blank" || $kind eq "code") {
        # A blank line parts the comments above from the code below; commented-out code is still reported.
        my ($code, $below) = $kind eq "code" ? ($line, $number) : ("", undef);
        my ($name) = @pending ? $pending[0]{text} =~ /^(\w+)/ : ();
        # A Go doc comment starts with the name the line below declares (Client is ... above type Client); go doc
        # reads it.
        @pending = () if $syntax->{godoc} && defined $name && $code =~ /^(?:func|type|var|const)\b.*\b\Q$name\E\b/;
        push @found, map +{ %$_, code => $code, below => $below }, @pending;
        @pending = ();
      }
    }
    return @found, map +{ %$_, code => "" }, @pending;
  };

  if (shift(@ARGV) eq "--all") {
    for my $path (@ARGV) {
      my ($syntax, $content) = $load->($path) or next;
      for my $comment ($scan->($syntax, $content)) {
        my $why = $reason->(@$comment{qw(text code)}) or next;
        print "$path:$comment->{line}: $why: ", substr($comment->{text}, 0, $limit{cut}), "\n";
      }
    }
    exit;
  }

  my ($tool, $path, @strings) = map { my $text = decode_base64($_); utf8::decode($text); $text } <STDIN>;
  # Nothing comes in when jq could not read the hook JSON as an edit.
  defined $path or exit;
  my ($syntax, $content) = $load->($path) or exit;
  my @edits;
  if ($tool eq "Write") {
    # Outside git, or not in HEAD yet, every comment of the file is new: git saying so on stderr is no error here.
    open my $stderr, ">&", \*STDERR or exit;
    open STDERR, ">", "/dev/null" or exit;
    my $started = open my $git, "-|", "git", "-C", dirname($path), "show", "HEAD:./" . basename($path);
    open STDERR, ">&", $stderr or exit;
    $started or exit;
    my $head = do { local $/; <$git> } // "";
    close $git or $head = "";
    utf8::decode($head);
    @edits = ([1, $content, $head]);
  } else {
    while (my ($old, $new) = splice @strings, 0, 2) {
      # forge: an edit stands at the first place its new text appears, so one that also appears earlier in the file is
      # reported there; the structured patch in tool_response, if it carries the line, would place it exactly.
      my $at = index $content, $new;
      push @edits, [1 + (substr($content, 0, $at) =~ tr/\n//), $new, $old] if $at >= 0;
    }
  }
  # A line of the new text that the old text lacks is new; the rest of the file was there before the edit.
  my %added;
  for (@edits) {
    my ($number, $new, $old) = @$_;
    my %before = map { $trim->($_) => 1 } split /\n/, $old;
    $added{$number++} ||= !$before{$trim->($_)} for split /\n/, $new;
  }

  my (@notices, %asked);
  for my $comment ($scan->($syntax, $content)) {
    my ($line, $text, $code, $below) = @$comment{qw(line text code below)};
    my $why = $added{$line} ? $reason->($text, $code)
      : defined $below && $added{$below} && !$asked{$below}++ ? "comment above changed code: still true?"
      : undef;
    push @notices, "line $line: $why: «" . substr($text, 0, $limit{cut}) . "»" if $why;
  }
  @notices or exit;
  my $more = @notices > $limit{notices} ? " (" . (@notices - $limit{notices}) . " more)" : "";
  splice @notices, $limit{notices};
  print "forgerdr comments: $path: ", join("; ", @notices), "$more. The rule: comments only where they are needed, and always current (forgerdr standards).";
  ' -- "$@"
}

if [ "$#" -eq 0 ]; then
  # Each string goes base64-encoded on a line of its own, so a newline inside one cannot split it.
  report="$(jq -r '
    .tool_name as $tool | .tool_input as $input
    | {Write: [], Edit: [$input], MultiEdit: $input.edits}[$tool]
    | [$tool, $input.file_path] + map(.old_string, .new_string)
    | if all(type == "string") then .[] | @base64 else error("not an edit") end
  ' 2>/dev/null | detect --hook)" || exit 0
  [ -n "$report" ] || exit 0
  jq -nc --arg context "$report" '{hookSpecificOutput:{hookEventName:"PostToolUse",additionalContext:$context}}'
  exit 0
fi
[ "$1" = --all ] || { printf 'Usage: comment-check.sh [--all <file>...]\n' >&2; exit 2; }
detect "$@"
