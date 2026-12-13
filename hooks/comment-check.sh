#!/usr/bin/env bash
# Lists the comments that break the comment rule of rules/standards.md where plain text rules can tell: one that
# repeats the names in the code below it, and commented-out code. They are candidates for a reader to judge, so it
# exits 0 even when it finds some.
# Usage: comment-check.sh --all <file>...
#   prints "<path>:<line>: <reason>: <comment>" for each candidate; files of other languages, unreadable, binary or not
#   UTF-8 are skipped.
set -euo pipefail

[ "${1:-}" = --all ] || { printf 'Usage: comment-check.sh --all <file>...\n' >&2; exit 2; }
shift

perl -CSA -e '
  use strict; use warnings;
  my %limit = (share => 0.8, words => 2, letters => 3, cut => 80);
  my %syntax;
  $syntax{$_} = { line => "#" } for qw(sh bash py rb yaml yml toml);
  # /// and //! open C#, Rust and Swift doc comments and --- Lua language server annotations: tools read them.
  $syntax{$_} = { line => "//", block => 1, doc => qr{^//[/!]} } for qw(js mjs cjs ts mts cts jsx tsx java kt cs rs swift c h cpp);
  $syntax{go} = { line => "//", block => 1, godoc => 1 };
  $syntax{lua} = { line => "--", doc => qr/^---/ };
  $syntax{sql} = { line => "--" };
  $syntax{$_} = { block => 1 } for qw(css scss less);
  my %stop = map { $_ => 1 } qw(the and for with this that from into when then its are was but not all any one our you has have been call calls);
  my $exempt = qr/^(?:eslint-disable|biome-ignore|\@ts-|shellcheck\b|noqa\b|prettier-ignore|SPDX|Copyright\b|forge:)/i;

  # camelCase and PascalCase boundaries, HTMLParser read as HTML and Parser; snake and kebab case split on the way in.
  my $parts = sub { map { lc } map { split /(?<=[a-z\d])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/ } $_[0] =~ /([\p{L}\d]+)/g };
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
  my $report = sub {
    my ($path, $code, @comments) = @_;
    for (@comments) {
      my ($number, $text) = @$_;
      my $why = $reason->($text, $code) or next;
      print "$path:$number: $why: ", substr($text, 0, $limit{cut}), "\n";
    }
  };

  for my $path (@ARGV) {
    my ($ext) = $path =~ /\.(\w+)\z/;
    my $syntax = defined $ext && $syntax{lc $ext} or next;
    my $marker = $syntax->{line};
    -f $path or next;
    open my $in, "<:raw", $path or next;
    my $content = do { local $/; <$in> };
    close $in;
    next if !defined $content || index($content, "\0") >= 0 || !utf8::decode($content);

    my ($number, $block, $leading, @pending) = (0, undef, 1);
    for my $raw (split /\n/, $content) {
      $number++;
      (my $line = $raw) =~ s/^\s+|\s+\z//g;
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
      $body =~ s/^\s+|\s+\z//g;
      # The leading block is the file header: it says what the file is, not what the line below it does.
      $kind = "header" if $kind eq "comment" && $leading;
      $leading = 0 if $kind eq "blank" || $kind eq "code";

      if ($kind eq "comment") {
        push @pending, [$number, $body] unless $body =~ $exempt;
      } elsif ($kind eq "blank" || $kind eq "code") {
        # A blank line parts the comments above from the code below; commented-out code is still reported.
        my $code = $kind eq "code" ? $line : "";
        my ($name) = @pending ? $pending[0][1] =~ /^(\w+)/ : ();
        # A Go doc comment starts with the name the line below declares (Client is ... above type Client); go doc reads it.
        @pending = () if $syntax->{godoc} && defined $name && $code =~ /^(?:func|type|var|const)\b.*\b\Q$name\E\b/;
        $report->($path, $code, @pending);
        @pending = ();
      }
    }
    $report->($path, "", @pending);
  }
' -- "$@"
