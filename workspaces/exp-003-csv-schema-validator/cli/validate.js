#!/usr/bin/env node

/**
 * CSV Schema Validator - CLI Runner
 * Usage: node validate.js <schema.json> <data.csv>
 */

const fs = require('fs');

function parseCSV(text) {
    const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0);
    if (lines.length === 0) return { headers: [], rows: [] };
    
    const parseLine = (line) => {
        const result = [];
        let current = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
            const char = line[i];
            if (char === '"') {
                if (inQuotes && line[i+1] === '"') { current += '"'; i++; }
                else { inQuotes = !inQuotes; }
            } else if (char === ',' && !inQuotes) {
                result.push(current.trim());
                current = '';
            } else {
                current += char;
            }
        }
        result.push(current.trim());
        return result;
    };

    const headers = parseLine(lines[0]);
    const rows = lines.slice(1).map(line => {
        const values = parseLine(line);
        const obj = {};
        headers.forEach((h, idx) => {
            obj[h] = values[idx] !== undefined ? values[idx] : '';
        });
        return obj;
    });
    return { headers, rows };
}

function validateValue(val, type) {
    if (val === '' || val === null || val === undefined) return false;
    switch (type) {
        case 'number': return !isNaN(Number(val));
        case 'boolean': return ['true', 'false', '1', '0', 'yes', 'no'].includes(val.toLowerCase());
        case 'email': return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
        case 'date': return !isNaN(Date.parse(val));
        case 'string':
        default:
            return true;
    }
}

function main() {
    const args = process.argv.slice(2);
    if (args.length < 2) {
        console.error('Usage: node validate.js <schema.json> <data.csv>');
        process.exit(1);
    }

    const schemaPath = args[0];
    const csvPath = args[1];

    try {
        const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
        const csvText = fs.readFileSync(csvPath, 'utf8');
        const { rows } = parseCSV(csvText);

        let errors = [];
        rows.forEach((row, rowIndex) => {
            schema.fields.forEach(field => {
                const val = row[field.name];
                if (field.required && (val === undefined || val === '')) {
                    errors.push({ row: rowIndex + 2, field: field.name, message: 'Missing required field' });
                } else if (val !== undefined && val !== '' && !validateValue(val, field.type)) {
                    errors.push({ row: rowIndex + 2, field: field.name, message: `Type mismatch. Expected ${field.type}` });
                }
            });
        });

        if (errors.length > 0) {
            console.error(`Validation FAILED: Found ${errors.length} errors across CSV.`);
            errors.slice(0, 10).forEach(e => {
                console.error(`  Row ${e.row}, Field '${e.field}': ${e.message}`);
            });
            process.exit(2);
        } else {
            console.log(`Validation PASSED: ${rows.length} rows successfully verified against schema.`);
            process.exit(0);
        }
    } catch (err) {
        console.error('Error executing validation:', err.message);
        process.exit(1);
    }
}

main();
