//! Pure helpers for the assistant's local tools: a small arithmetic evaluator.

/// Evaluates an arithmetic expression with `+ - * / % ^`, parentheses and decimal numbers.
/// Nothing is executed: the text is parsed by a fixed grammar, so it cannot run code.
pub fn evaluate_expression(expression: &str) -> Result<f64, String> {
    let tokens: Vec<char> = expression.chars().filter(|c| !c.is_whitespace()).collect();
    if tokens.is_empty() {
        return Err("The expression is empty.".to_string());
    }
    if tokens.len() > 500 {
        return Err("The expression is too long.".to_string());
    }
    let mut parser = Parser {
        tokens,
        position: 0,
        depth: 0,
    };
    let value = parser.sum()?;
    if parser.position != parser.tokens.len() {
        return Err(format!(
            "Unexpected character '{}'.",
            parser.tokens[parser.position]
        ));
    }
    if !value.is_finite() {
        return Err("The result is not a finite number.".to_string());
    }
    Ok(value)
}

struct Parser {
    tokens: Vec<char>,
    position: usize,
    depth: usize,
}

impl Parser {
    fn peek(&self) -> Option<char> {
        self.tokens.get(self.position).copied()
    }

    fn take(&mut self, expected: char) -> bool {
        if self.peek() == Some(expected) {
            self.position += 1;
            return true;
        }
        false
    }

    fn sum(&mut self) -> Result<f64, String> {
        let mut value = self.product()?;
        loop {
            if self.take('+') {
                value += self.product()?;
            } else if self.take('-') {
                value -= self.product()?;
            } else {
                return Ok(value);
            }
        }
    }

    fn product(&mut self) -> Result<f64, String> {
        let mut value = self.power()?;
        loop {
            if self.take('*') {
                value *= self.power()?;
            } else if self.take('/') {
                let divisor = self.power()?;
                if divisor == 0.0 {
                    return Err("Division by zero.".to_string());
                }
                value /= divisor;
            } else if self.take('%') {
                let divisor = self.power()?;
                if divisor == 0.0 {
                    return Err("Division by zero.".to_string());
                }
                value %= divisor;
            } else {
                return Ok(value);
            }
        }
    }

    fn power(&mut self) -> Result<f64, String> {
        let base = self.unary()?;
        if self.take('^') {
            // Right-associative: 2^3^2 is 2^(3^2).
            let exponent = self.power()?;
            return Ok(base.powf(exponent));
        }
        Ok(base)
    }

    fn unary(&mut self) -> Result<f64, String> {
        if self.take('-') {
            return Ok(-self.unary()?);
        }
        if self.take('+') {
            return self.unary();
        }
        self.atom()
    }

    fn atom(&mut self) -> Result<f64, String> {
        if self.take('(') {
            self.depth += 1;
            if self.depth > 50 {
                return Err("The expression is nested too deeply.".to_string());
            }
            let value = self.sum()?;
            if !self.take(')') {
                return Err("A closing parenthesis is missing.".to_string());
            }
            self.depth -= 1;
            return Ok(value);
        }
        let start = self.position;
        while self.peek().is_some_and(|c| c.is_ascii_digit() || c == '.') {
            self.position += 1;
        }
        if start == self.position {
            return Err(match self.peek() {
                Some(c) => format!("Unexpected character '{c}'."),
                None => "The expression ends too early.".to_string(),
            });
        }
        let text: String = self.tokens[start..self.position].iter().collect();
        text.parse::<f64>()
            .map_err(|_| format!("'{text}' is not a number."))
    }
}

/// Formats a result without a trailing `.0` for whole numbers.
pub fn format_number(value: f64) -> String {
    if value.fract() == 0.0 && value.abs() < 1e15 {
        format!("{value:.0}")
    } else {
        let text = format!("{value:.10}");
        text.trim_end_matches('0').trim_end_matches('.').to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evaluates_with_precedence_parentheses_and_unary_minus() {
        assert_eq!(evaluate_expression("1 + 2 * 3"), Ok(7.0));
        assert_eq!(evaluate_expression("(1 + 2) * 3"), Ok(9.0));
        assert_eq!(evaluate_expression("2 ^ 3 ^ 2"), Ok(512.0));
        assert_eq!(evaluate_expression("-4 + 10 % 4"), Ok(-2.0));
        assert_eq!(evaluate_expression("1.5 * -(2 + 2)"), Ok(-6.0));
        assert_eq!(format_number(7.0), "7");
        assert_eq!(format_number(0.1 + 0.2), "0.3");
        assert_eq!(format_number(1.0 / 3.0), "0.3333333333");
    }

    #[test]
    fn rejects_anything_that_is_not_arithmetic() {
        for bad in [
            "",
            "2 +",
            "(2 + 3",
            "2 + 3)",
            "1 / 0",
            "5 % 0",
            "abc",
            "2 ** ",
            "system(\"x\")",
            "1.2.3",
        ] {
            assert!(evaluate_expression(bad).is_err(), "{bad:?} should fail");
        }
        assert!(evaluate_expression(&"(".repeat(60)).is_err());
        assert!(evaluate_expression(&"1+".repeat(300)).is_err());
        assert!(
            evaluate_expression("10 ^ 1000").is_err(),
            "overflow is reported"
        );
    }
}
