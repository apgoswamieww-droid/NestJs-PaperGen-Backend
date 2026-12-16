import { Types } from 'mongoose';
import {
  buildStudentProfile,
  toStudentProfileRecord,
  type StudentProfileReferenceScope,
} from './student-profile.js';

const REFS: StudentProfileReferenceScope = {
  mediumIds: new Set([new Types.ObjectId().toHexString()]),
  standardIds: new Set([new Types.ObjectId().toHexString()]),
  subjectIds: new Set([new Types.ObjectId().toHexString()]),
};

describe('student-profile', () => {
  it('accepts and maps a valid base64 profile picture', () => {
    const validPng = 'data:image/png;base64,iVBORw0KGgo=';
    const { value, errors } = buildStudentProfile(
      { firstName: 'Aarav', profilePicture: validPng },
      REFS,
    );

    expect(errors).toEqual([]);
    expect(value.profilePicture).toBe(validPng);

    const record = toStudentProfileRecord({
      surname: '',
      firstName: 'Aarav',
      lastName: '',
      grNumber: '',
      rollNumber: '',
      fatherFullName: '',
      motherFullName: '',
      gender: null,
      dateOfBirth: null,
      address: '',
      mobile: '',
      whatsappNumber: '',
      stream: null,
      scienceGroup: null,
      subjectIds: [],
      aadhaarNumber: '',
      mediumId: null,
      standardId: null,
      profilePicture: validPng,
    });

    expect(record?.profilePicture).toBe(validPng);
  });

  it('rejects unsupported profile picture formats', () => {
    const { errors } = buildStudentProfile(
      { firstName: 'Aarav', profilePicture: 'data:text/plain;base64,SGVsbG8=' },
      REFS,
    );

    expect(errors).toContain(
      'profilePicture must be a valid PNG, JPEG or WebP image.',
    );
  });
});
